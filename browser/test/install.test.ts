// The installer against a registry on this computer and small packages made here, whose Playwright only pretends.

import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { Installer } from "../install.ts";
import type { Source } from "../playwright.ts";
import type { Installation } from "../protocol.ts";
import { settled } from "./kit.ts";

const VERSION = "1.0.0";
const PACKAGE = `playwright-core-${VERSION}`;

type Entry = { path: string; content?: string; kind?: string; link?: string };

function tgz(entries: Entry[]) {
	const blocks = entries.flatMap(({ path, content = "", kind = "0", link = "" }) => {
		const header = Buffer.alloc(512);
		header.write(path, 0);
		header.write("0000644\0", 100);
		header.write(`${Buffer.byteLength(content).toString(8).padStart(11, "0")}\0`, 124);
		header.write("        ", 148);
		header.write(kind, 156);
		header.write(link, 157);
		header.write("ustar\x0000", 257);
		const sum = header.reduce((all, byte) => all + byte, 0);
		header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
		const body = Buffer.alloc(Math.ceil(Buffer.byteLength(content) / 512) * 512);
		body.write(content);
		return [header, body];
	});
	return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

const FINISHES = `
	const { mkdirSync, writeFileSync } = require("node:fs");
	const folder = process.env.PLAYWRIGHT_BROWSERS_PATH + "/chromium-1";
	mkdirSync(folder, { recursive: true });
	writeFileSync(folder + "/chrome", "");
	writeFileSync(folder + "/INSTALLATION_COMPLETE", "");
	writeFileSync(process.env.PLAYWRIGHT_BROWSERS_PATH + "/arguments", process.argv.slice(2).join(" "));
`;

/** As Playwright does it: a second process writes the archive into a folder in the temporary one. This one never ends. */
const HANGS = `
	const { fork } = require("node:child_process");
	const { mkdtempSync, writeFileSync } = require("node:fs");
	const { join } = require("node:path");
	const { tmpdir } = require("node:os");
	if (process.argv[2] === "download") {
		writeFileSync(join(process.argv[3], "part.zip"), "half of it");
		writeFileSync(process.env.PLAYWRIGHT_BROWSERS_PATH + "/pids", process.ppid + " " + process.pid);
	} else {
		fork(__filename, ["download", mkdtempSync(join(tmpdir(), "playwright-download-"))]);
	}
	setInterval(() => {}, 1000);
`;

const playwright = (cli = FINISHES): Entry[] => [
	{ path: "package/package.json", content: JSON.stringify({ name: "playwright-core", version: VERSION }) },
	{
		path: "package/index.js",
		content: `globalThis.playwrightLoads = (globalThis.playwrightLoads ?? 0) + 1;
			const path = process.env.PLAYWRIGHT_BROWSERS_PATH + "/chromium-1/chrome";
			module.exports = { chromium: { executablePath: () => path } };`,
	},
	{ path: "package/cli.js", content: cli },
	{ path: "package/lib/deep/file.js", content: "x".repeat(2000) },
];

/** How often Node ran the pretended package's script. */
const counted = globalThis as { playwrightLoads?: number };

const integrity = (file: Buffer) => `sha512-${createHash("sha512").update(file).digest("base64")}`;

/** An empty data folder, an empty folder for browsers, and a registry that answers as told. */
async function world(t: TestContext, answer: RequestListener) {
	const root = await realpath(await mkdtemp(join(tmpdir(), "browser-install-")));
	const data = join(root, "data");
	const browsers = join(root, "browsers");
	await mkdir(browsers);
	const before = process.env.PLAYWRIGHT_BROWSERS_PATH;
	process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
	const server = createServer(answer);
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const address = server.address();
	assert(address && typeof address !== "string");
	const installers: Installer[] = [];
	t.after(async () => {
		await Promise.all(installers.map((installer) => installer.stop()));
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
		if (before === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
		else process.env.PLAYWRIGHT_BROWSERS_PATH = before;
		await rm(root, { recursive: true, force: true });
	});
	const source = (file: Buffer): Source => ({
		version: VERSION,
		url: `http://127.0.0.1:${address.port}/package.tgz`,
		integrity: integrity(file),
	});
	return {
		root,
		data,
		browsers,
		server,
		source,
		installer: (file: Buffer) => {
			const installer = new Installer(data, source(file));
			installers.push(installer);
			return installer;
		},
		left: () => readdir(data).catch(() => []),
	};
}

async function until<Value>(what: string, look: () => Value | Promise<Value>): Promise<NonNullable<Value>> {
	for (const end = Date.now() + 15_000; Date.now() < end; await sleep(20)) {
		const value = await look();
		if (value) return value;
	}
	assert.fail(`Waited in vain: ${what}`);
}

function alive(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** The pretended installer and the process it downloads in, once the download is under way. */
const downloading = (browsers: string) =>
	until("the download", async () => {
		const pids = await readFile(join(browsers, "pids"), "utf8").catch(() => "");
		return pids ? pids.split(" ").map(Number) : undefined;
	});

/** Ends them if the test failed to see them end: a test leaves no process behind, whatever it finds. */
function end(pids: number[]) {
	for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
}

test("fetches, checks and unpacks the package, then loads it", async (t) => {
	const file = tgz(playwright());
	const { data, browsers, installer, left } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	assert.deepEqual(it.now(), { kind: "missing" });
	assert.equal(it.chromium(), undefined);
	assert.deepEqual(await left(), []);
	it.start();
	assert.deepEqual(it.now(), { kind: "downloading", part: "tools" });
	assert.equal(await settled(it), undefined);
	assert.equal(it.chromium()?.executablePath(), join(browsers, "chromium-1/chrome"));
	assert.deepEqual(await left(), [PACKAGE]);
	assert.equal(await readFile(join(data, PACKAGE, "lib/deep/file.js"), "utf8"), "x".repeat(2000));
	assert.equal(installer(file).now(), undefined);
});

test("leaves nothing behind when the checksum is wrong, and a second try works", async (t) => {
	const file = tgz(playwright());
	let sent = Buffer.from(file);
	sent[sent.length >> 1] ^= 1;
	const { installer, left } = await world(t, (_, answer) => answer.end(sent));
	const it = installer(file);
	it.start();
	assert.deepEqual(await settled(it), { kind: "failed", why: "changed" });
	assert.deepEqual(await left(), []);
	sent = file;
	it.start();
	assert.equal(await settled(it), undefined);
	assert.deepEqual(await left(), [PACKAGE]);
});

test("leaves nothing behind when the download is cut off", async (t) => {
	const file = tgz(playwright());
	let cut = true;
	const { installer, left } = await world(t, (_, answer) => {
		if (!cut) return answer.end(file);
		answer.writeHead(200, { "content-length": file.length });
		answer.write(file.subarray(0, file.length >> 1), () => answer.destroy());
	});
	const it = installer(file);
	it.start();
	assert.deepEqual(await settled(it), { kind: "failed", why: "unreachable" });
	assert.deepEqual(await left(), []);
	cut = false;
	it.start();
	assert.equal(await settled(it), undefined);
});

test("says so when the registry can not be reached", async (t) => {
	const file = tgz(playwright());
	const { server, installer, left } = await world(t, (_, answer) => {
		answer.statusCode = 500;
		answer.end(file);
	});
	const it = installer(file);
	it.start();
	assert.deepEqual(await settled(it), { kind: "failed", why: "unreachable" });
	server.closeAllConnections();
	await new Promise((done) => server.close(done));
	it.start();
	assert.deepEqual(await settled(it), { kind: "failed", why: "unreachable" });
	assert.deepEqual(await left(), []);
});

test("downloads once however often it is pressed", async (t) => {
	const file = tgz(playwright());
	let requests = 0;
	const { installer } = await world(t, (_, answer) => {
		requests++;
		setTimeout(() => answer.end(file), 50);
	});
	const it = installer(file);
	for (let press = 0; press < 5; press++) it.start();
	assert.equal(await settled(it), undefined);
	it.start();
	assert.equal(it.now(), undefined);
	assert.equal(requests, 1);
});

test("takes a Chromium without its finished mark for missing", async (t) => {
	const file = tgz(playwright(""));
	const { browsers, installer } = await world(t, (_, answer) => answer.end(file));
	await mkdir(join(browsers, "chromium-1"));
	await writeFile(join(browsers, "chromium-1/chrome"), "");
	const it = installer(file);
	it.start();
	assert.deepEqual(await settled(it), { kind: "failed", why: "browser" });
	const later = installer(file);
	assert.deepEqual(later.now(), { kind: "missing" });
	assert.equal(later.chromium(), undefined);
	await writeFile(join(browsers, "chromium-1/INSTALLATION_COMPLETE"), "");
	assert.equal(later.now(), undefined);
	assert.equal(it.now(), undefined);
});

test("refuses an entry outside the package", async (t) => {
	let file = tgz([]);
	const { root, installer, left } = await world(t, (_, answer) => answer.end(file));
	const before = await readdir(root);
	const outside: Entry[] = [
		{ path: "package/../../x", content: "x" },
		{ path: "/package/x", content: "x" },
		{ path: "other/x", content: "x" },
		{ path: "package/link", kind: "2", link: "/etc" },
		{ path: "package/link", kind: "1", link: "package/index.js" },
	];
	for (const entry of outside) {
		file = tgz([...playwright(), entry]);
		const it = installer(file);
		it.start();
		assert.deepEqual(await settled(it), { kind: "failed", why: "changed" }, entry.path);
		assert.deepEqual(await left(), []);
	}
	assert.deepEqual((await readdir(root)).sort(), [...before, "data"].sort());
	assert(!existsSync(join(dirname(root), "x")));
});

test("puts a whole package in the place of a damaged one", async (t) => {
	const file = tgz(playwright());
	const { data, source } = await world(t, (_, answer) => answer.end(file));
	const damages: Record<string, string>[] = [
		// What an emptying that was killed leaves: a folder with files, and no package.json.
		{ "lib/deep/file.js": "x" },
		{ "package.json": "{}" },
		{ "package.json": "{}", "index.js": "module.exports = {" },
	];
	for (const [turn, damaged] of damages.entries()) {
		// A folder of its own each time: Node keeps a module it loaded by its path.
		const folder = join(data, String(turn));
		for (const [path, content] of Object.entries(damaged)) {
			await mkdir(dirname(join(folder, PACKAGE, path)), { recursive: true });
			await writeFile(join(folder, PACKAGE, path), content);
		}
		const it = new Installer(folder, source(file));
		assert.deepEqual(it.now(), { kind: "missing" });
		it.start();
		assert.equal(await settled(it), undefined);
		assert.deepEqual(await readdir(folder), [PACKAGE]);
	}
});

test("counts only Chromium's part, and never back", async (t) => {
	const file = tgz(
		playwright(`
			const lines = [
				"Downloading Chrome for Testing 1 (playwright chromium v1) from x", "|  |  10% of 190 MiB", "|  |  60% of 190 MiB",
				"Downloading Chrome for Testing 1 (playwright chromium v1) from y", "|  |  20% of 190 MiB", "|  |  80% of 190 MiB",
				"Downloading FFmpeg (playwright ffmpeg v1) from x", "|  | 100% of 1 MiB",
			];
			(async () => {
				for (const line of lines) {
					console.log(line);
					await new Promise((done) => setTimeout(done, 60));
				}
				${FINISHES}
			})();
		`),
	);
	const { installer } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	it.start();
	const seen: Installation[] = [];
	assert.equal(await settled(it, (now) => seen.push(now)), undefined);
	const percents = seen.flatMap((now) => (now.kind === "downloading" && now.percent ? [now.percent] : []));
	assert.deepEqual([...new Set(percents)], [10, 60, 80]);
	assert.deepEqual(
		percents,
		percents.toSorted((a, b) => a - b),
	);
});

test("stopping Chromium's download ends it and leaves nothing of it", async (t) => {
	const file = tgz(playwright(HANGS));
	const { browsers, installer, left } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	it.start();
	const pids = await downloading(browsers);
	try {
		assert.equal((await left()).length, 2);
		await it.stop();
		assert.deepEqual(await left(), [PACKAGE]);
		// Both closed their output by now. The system may take a moment more to forget a process that ended.
		for (let look = 0; look < 50 && pids.some(alive); look++) await sleep(20);
		assert.deepEqual(pids.map(alive), [false, false]);
		assert.deepEqual(it.now(), { kind: "missing" });
	} finally {
		end(pids);
	}
});

test("a killed Pi ends the download too, and the next start clears up after it", async (t) => {
	const hanging = tgz(playwright(HANGS));
	const { data, browsers, source, installer, left } = await world(t, (_, answer) => answer.end(hanging));
	const script = `
		const { Installer } = await import(${JSON.stringify(new URL("../install.ts", import.meta.url).href)});
		new Installer(${JSON.stringify(data)}, ${JSON.stringify(source(hanging))}).start();
	`;
	const pi: ChildProcess = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" });
	const gone = new Promise((done) => pi.once("close", done));
	let pids: number[] = [];
	try {
		pids = await downloading(browsers);
		pi.kill("SIGKILL");
		await gone;
		await until("the download's end", () => !pids.some(alive));
		assert.equal((await left()).length, 2);
		// The package is whole. Only its installer is another one now, which finishes.
		await writeFile(join(data, PACKAGE, "cli.js"), FINISHES);
		await mkdir(join(data, `${PACKAGE}.left`));
		const it = installer(hanging);
		it.start();
		assert.equal(await settled(it), undefined);
		assert.deepEqual(await left(), [PACKAGE]);
	} finally {
		pi.kill("SIGKILL");
		end(pids);
	}
});

test("clears up after a killed run also when everything is installed", async (t) => {
	const file = tgz(playwright());
	const { data, installer, left } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	it.start();
	assert.equal(await settled(it), undefined);
	const leave = async (name: string) => {
		await mkdir(join(data, name));
		await writeFile(join(data, name, "part.zip"), "half of it");
	};
	// No process has this number.
	const leftover = "chromium-download.999999-abcdef01";
	await leave(leftover);
	it.start();
	assert.equal(it.now(), undefined);
	assert.deepEqual(await left(), [PACKAGE]);
	// Pi starts again, and nobody presses Install. What another process is at work with stays.
	const others = `chromium-download.${process.ppid}-abcdef01`;
	await leave(leftover);
	await leave(others);
	assert.equal(installer(file).now(), undefined);
	assert.deepEqual((await left()).sort(), [others, PACKAGE].sort());
});

test("has Playwright fetch Chromium alone, and remove nobody's browser", async (t) => {
	const file = tgz(playwright());
	const { browsers, installer } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	it.start();
	assert.equal(await settled(it), undefined);
	assert.equal(await readFile(join(browsers, "arguments"), "utf8"), "install chromium --no-shell --no-remove");
});

test("loads the package once however often it is asked", async (t) => {
	const file = tgz(playwright());
	const { installer } = await world(t, (_, answer) => answer.end(file));
	const it = installer(file);
	counted.playwrightLoads = 0;
	it.start();
	assert.equal(await settled(it), undefined);
	for (let ask = 0; ask < 100; ask++) assert.equal(it.now(), undefined);
	assert.equal(counted.playwrightLoads, 1);
});
