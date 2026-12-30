// The one download, at the person's Install press: the pinned Playwright package from the npm registry, into the plugin's
// data folder, and then Playwright's own Chromium, which that package fetches. A download that fails, is stopped or dies
// with Pi leaves nothing that counts as installed, and can be tried again.

import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, sep } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { type BrowserType, PLAYWRIGHT, type Source } from "./playwright.ts";
import type { Installation } from "./protocol.ts";

type Why = Extract<Installation, { kind: "failed" }>["why"];

/** How long the registry may send nothing. */
const SILENCE = 30_000;
/** The package has 3 MB, and 14 MB unpacked. */
const PACKED_MOST = 20 * 1024 * 1024;
const UNPACKED_MOST = 200 * 1024 * 1024;
/** How long the installer may take to end when it is told to. */
const ENDING = 5_000;
/** A temporary folder this old is a leftover, even if its process's number is in use again. */
const LEFTOVER_AGE = 24 * 60 * 60 * 1000;

/**
 * Goes into Playwright's installer and, with Node's own flags, into the process that one downloads in. Both have the pipe
 * Pi holds as their input. Its end, by `stop()` or because Pi was killed, ends them: neither goes on for nobody. They end
 * by an exit, not a kill, since Playwright gives back its lock on the browsers' folder then, and a next start needn't wait.
 */
const END_WITH_PI = `data:text/javascript,${encodeURIComponent(
	'process.stdin.on("error",()=>{}).on("close",()=>process.exit(1)).resume().unref()',
)}`;

/** The temporary folders of this process's own runs. */
const inUse = new Set<string>();

/** A failure that has its word for the person. */
class Failure extends Error {
	readonly why: Why;
	constructor(why: Why, cause?: unknown) {
		super(`The browser's download failed: ${why}`, { cause });
		this.why = why;
	}
}

type Run = { abort: AbortController; status: Installation; done: Promise<void> };

export class Installer {
	private readonly folder: string;
	private readonly source: Source;
	/** The package's folder. It gets this name only when it is whole. */
	private readonly target: string;
	private run?: Run;
	private failed?: Why;
	private loaded?: BrowserType;
	/** The package is there and can't be loaded: not tried again before a new one is. */
	private damaged = false;

	constructor(folder: string, source: Source = PLAYWRIGHT) {
		this.folder = folder;
		this.source = source;
		this.target = join(folder, `playwright-core-${source.version}`);
		// Also here: with everything installed, nobody is offered a press that calls `start()`.
		this.sweep();
	}

	/** What is missing, without fetching it. Asked many times a second: once Playwright is loaded, three looks at the disk. */
	now(): Installation | undefined {
		if (this.run && !this.run.abort.signal.aborted) return this.run.status;
		if (this.chromium()) return undefined;
		return this.failed ? { kind: "failed", why: this.failed } : { kind: "missing" };
	}

	/** Playwright's browser type, once it and its Chromium are there. */
	chromium(): BrowserType | undefined {
		const type = this.load();
		return type && finished(type) ? type : undefined;
	}

	/** Fetches what is missing. Nothing to wait for: `now()` tells how it goes. */
	start(): void {
		const before = this.run;
		if (before && !before.abort.signal.aborted) return;
		this.sweep();
		if (!before && this.chromium()) return;
		this.failed = undefined;
		const run: Run = {
			abort: new AbortController(),
			status: { kind: "downloading", part: "tools" },
			done: Promise.resolve(),
		};
		this.run = run;
		run.done = (async () => {
			let why: Why | undefined;
			try {
				await before?.done;
				await this.install(run);
			} catch (error) {
				why = error instanceof Failure ? error.why : "disk";
			}
			if (this.run !== run) return;
			this.run = undefined;
			if (!run.abort.signal.aborted) this.failed = why;
		})();
	}

	/** Ends the fetch and the installer. Done once both are over and their temporary files are gone. */
	async stop(): Promise<void> {
		this.run?.abort.abort();
		await this.run?.done;
	}

	private async install(run: Run) {
		const { signal } = run.abort;
		signal.throwIfAborted();
		await mkdir(this.folder, { recursive: true });
		if (!this.load()) await this.fetchPackage(signal);
		signal.throwIfAborted();
		const type = this.load();
		if (!type) throw new Failure("changed");
		if (finished(type)) return;
		run.status = { kind: "downloading", part: "chromium" };
		await this.fetchChromium(run);
		if (!finished(type)) throw new Failure("browser");
	}

	private async fetchPackage(signal: AbortSignal) {
		const packed = await download(this.source.url, signal);
		const expected = Buffer.from(this.source.integrity.replace(/^sha512-/, ""), "base64");
		if (!createHash("sha512").update(packed).digest().equals(expected)) throw new Failure("changed");
		const files = await unpack(packed);
		await this.temporary(basename(this.target), async (fresh) => {
			for (const { path, content, mode } of files) {
				signal.throwIfAborted();
				const file = join(fresh, path);
				await mkdir(dirname(file), { recursive: true });
				await writeFile(file, content, { flag: "wx", mode });
			}
			await this.place(fresh);
		});
	}

	/** Gives the whole package its name. Another process may have been quicker; what is there and doesn't load makes room. */
	private async place(fresh: string) {
		if (existsSync(this.target)) {
			this.damaged = false;
			if (this.load()) return;
			// Moved away in one step: a kill while a folder is being emptied would leave half of it under the name.
			await this.temporary(basename(this.target), async (old) => {
				await rename(this.target, join(old, "damaged"));
			});
		}
		try {
			await rename(fresh, this.target);
		} catch (error) {
			if (!existsSync(join(this.target, "package.json"))) throw error;
		}
		this.damaged = false;
	}

	/**
	 * Has Playwright fetch its Chromium. The archive goes through a folder of ours instead of the system's temporary one,
	 * where Playwright would leave it when it is ended.
	 */
	private async fetchChromium(run: Run) {
		const { signal } = run.abort;
		await this.temporary("chromium-download", async (temporary) => {
			signal.throwIfAborted();
			// `--no-remove`: without it Playwright deletes browsers other programs left unused.
			const args = ["--import", END_WITH_PI, join(this.target, "cli.js")];
			const child = spawn(process.execPath, [...args, "install", "chromium", "--no-shell", "--no-remove"], {
				// Playwright says nothing of its progress when npm is told to be quiet.
				env: { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary, npm_config_loglevel: "notice" },
				stdio: ["pipe", "pipe", "ignore"],
				windowsHide: true,
			});
			child.stdin.on("error", () => {});
			let killing: NodeJS.Timeout | undefined;
			const end = () => {
				child.stdin.destroy();
				killing = setTimeout(() => child.kill("SIGKILL"), ENDING);
			};
			signal.addEventListener("abort", end);
			// FFmpeg comes after Chromium and counts from 1% again, and so does a second try at Chromium.
			let counts = false;
			let percent = 0;
			createInterface({ input: child.stdout }).on("line", (line) => {
				if (line.startsWith("Downloading ")) counts = line.includes("(playwright chromium v");
				const now = counts ? Number(line.match(/(\d+)% of /)?.[1] ?? 0) : 0;
				if (now <= percent) return;
				percent = Math.min(now, 100);
				run.status = { kind: "downloading", part: "chromium", percent };
			});
			try {
				await closed(child);
			} finally {
				signal.removeEventListener("abort", end);
				clearTimeout(killing);
			}
		});
	}

	/** Runs `use` with a temporary folder beside the package, which is gone after it, whatever happened. */
	private async temporary(name: string, use: (path: string) => Promise<void>) {
		const path = join(this.folder, `${name}.${process.pid}-${randomBytes(4).toString("hex")}`);
		inUse.add(path);
		try {
			await mkdir(path);
			await use(path);
		} finally {
			await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
			inUse.delete(path);
		}
	}

	/** Removes what killed runs left. Another process may be at work in the same folder: its temporary folders stay. */
	private sweep() {
		try {
			for (const name of readdirSync(this.folder)) {
				if (![basename(this.target), "chromium-download"].some((of) => name.startsWith(`${of}.`))) continue;
				const path = join(this.folder, name);
				if (inUse.has(path)) continue;
				const pid = Number(name.match(/\.(\d+)-[0-9a-f]{8}$/)?.[1] ?? 0);
				// One that can't be removed, or that another process just removed, doesn't keep the others.
				try {
					const age = Date.now() - statSync(path).mtimeMs;
					if (pid !== process.pid && alive(pid) && age < LEFTOVER_AGE) continue;
					rmSync(path, { recursive: true, force: true });
				} catch {}
			}
		} catch {
			// No folder yet, or none that can be read: a download says so.
		}
	}

	/** Loads the package if it is there. Its 14 MB of script are read once. */
	private load(): BrowserType | undefined {
		if (!existsSync(join(this.target, "package.json"))) this.loaded = undefined;
		else if (!this.loaded && !this.damaged) this.read();
		return this.loaded;
	}

	private read() {
		try {
			const require = createRequire(join(realpathSync(this.target), "package.json"));
			try {
				const type: BrowserType = require("./index.js").chromium;
				if (typeof type.executablePath() === "string" && existsSync(join(this.target, "cli.js")))
					this.loaded = type;
			} finally {
				// What did load of a damaged package must not stay for the whole one that takes its place.
				if (!this.loaded) forget(require, dirname(require.resolve("./package.json")));
			}
		} catch {}
		this.damaged = !this.loaded;
	}
}

function forget(require: NodeJS.Require, folder: string) {
	for (const file of Object.keys(require.cache)) if (file.startsWith(folder + sep)) delete require.cache[file];
}

/** Whether Playwright's Chromium is there and whole: the mark is written last, the executable long before it. */
function finished(type: BrowserType): boolean {
	try {
		const executable = type.executablePath();
		const parts = executable.split(sep);
		const revision = parts.findLastIndex((part) => /^chromium-\d+$/.test(part));
		if (revision < 0 || !existsSync(executable)) return false;
		return existsSync([...parts.slice(0, revision + 1), "INSTALLATION_COMPLETE"].join(sep));
	} catch {
		return false;
	}
}

function alive(pid: number): boolean {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** Until the installer and the process it downloads in are over: both hold its output open. */
function closed(child: ChildProcess): Promise<void> {
	return new Promise((done, fail) => {
		child.once("error", (error) => fail(new Failure("browser", error)));
		child.once("close", (code) => (code === 0 ? done() : fail(new Failure("browser"))));
	});
}

/** The whole file, or `unreachable`; `changed` for one far larger than the package. */
async function download(url: string, stop: AbortSignal): Promise<Buffer> {
	const silence = new AbortController();
	const timer = setTimeout(() => silence.abort(), SILENCE);
	try {
		const answer = await fetch(url, { signal: AbortSignal.any([stop, silence.signal]) });
		if (answer.status !== 200 || !answer.body) {
			await answer.body?.cancel();
			throw new Failure("unreachable");
		}
		const chunks: Uint8Array[] = [];
		let size = 0;
		for await (const chunk of answer.body) {
			timer.refresh();
			size += chunk.length;
			if (size > PACKED_MOST) throw new Failure("changed");
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	} catch (error) {
		throw error instanceof Failure ? error : new Failure("unreachable", error);
	} finally {
		clearTimeout(timer);
	}
}

type PackedFile = { path: string; content: Buffer; mode: number };

/** Every file of an npm package, its path without `package/`. One entry that isn't a plain file in there refuses them all. */
async function unpack(packed: Buffer): Promise<PackedFile[]> {
	const tar = await promisify(gunzip)(packed, { maxOutputLength: UNPACKED_MOST }).catch((error) => {
		throw new Failure("changed", error);
	});
	const files = new Map<string, PackedFile>();
	for (let at = 0; ; ) {
		const header = tar.subarray(at, at + 512);
		if (header.length < 512) throw new Failure("changed");
		// An empty block is the end.
		if (header.every((byte) => byte === 0)) break;
		const text = (from: number, to: number) => header.toString("utf8", from, to).split("\0", 1)[0];
		const number = (from: number, to: number) => {
			const digits = text(from, to).trim();
			if (!/^[0-7]+$/.test(digits)) throw new Failure("changed");
			return Number.parseInt(digits, 8);
		};
		const sum = header.reduce((all, byte, index) => all + (index >= 148 && index < 156 ? 32 : byte), 0);
		const kind = text(156, 157);
		const prefix = text(257, 262) === "ustar" ? text(345, 500) : "";
		const path = prefix ? `${prefix}/${text(0, 100)}` : text(0, 100);
		const size = number(124, 136);
		const content = tar.subarray(at + 512, at + 512 + size);
		const [top, ...inside] = path.split("/");
		if (
			sum !== number(148, 156) ||
			(kind !== "0" && kind !== "") ||
			content.length !== size ||
			top !== "package" ||
			inside.length === 0 ||
			inside.some((part) => part === "" || part === "." || part === ".." || /[\\:]/.test(part)) ||
			files.has(path)
		)
			throw new Failure("changed");
		files.set(path, { path: inside.join("/"), content, mode: number(100, 108) & 0o111 ? 0o755 : 0o644 });
		at += 512 + Math.ceil(size / 512) * 512;
	}
	if (files.size === 0) throw new Failure("changed");
	return [...files.values()];
}
