import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { SOONEST } from "../drop.ts";
import { ONCE_LEAD_MS } from "../vendor/automation/slots.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const VENDORED = join(ROOT, "calendar/vendor/automation");
const INSTALLED = join(ROOT, "node_modules/badlogic-automation");
const COMMIT = "c67028500948c8c5cafb14057df8142e53a0e43c";

const SHA256 = {
	"contract.ts": "c5c761db65b3c68d9e5a70207264a7eff71bc7cf7239f4b5e71e23192306fd7c",
	"messages.ts": "7319055d996787946a5982dc3f2d998eeec5cf598aed3bd3f2e171400a7cd29e",
	"plugin.ts": "0a3fca535c256f2cc22cde7d13559a953f24a74f5bbf6a9874e9072d027860a0",
	"slots.ts": "e9450e8e2c0c035ab58beef32692e7941a39ce8f24cf8e39c8d572c374c2c1ad",
	LICENSE: "9c7c5767da8b6deca86d88e4098d320d1a579e0f7958fb6778210be7c2d6cde2",
};

/** Every script of the bundle, as its path from the root with "/". */
function scripts(folder = ROOT): string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return scripts(path);
		return /\.[cm]?[jt]sx?$/.test(entry.name) ? [relative(ROOT, path).split(sep).join("/")] : [];
	});
}

/** What a script imports, in any of the ways there are to write it. */
function importsOf(file: string): string[] {
	const text = readFileSync(join(ROOT, file), "utf8");
	return [...text.matchAll(/\b(?:from|import|require)\s*\(?\s*["'`]([^"'`\n]+)["'`]/g)].map((match) => match[1] ?? "");
}

it("refuses an automation's next run by the plugin's own limit", () => {
	assert.equal(SOONEST, ONCE_LEAD_MS);
});

it("V1 carries the Automation plugin's contract byte for byte", (t) => {
	const installed = existsSync(INSTALLED);
	for (const [file, sha] of Object.entries(SHA256)) {
		const bytes = readFileSync(join(VENDORED, file));
		assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, file);
		if (installed) assert.ok(bytes.equals(readFileSync(join(INSTALLED, file))), `${file} is not the installed one`);
	}
	if (!installed)
		t.diagnostic(
			`not compared with the plugin itself; to: npm install --no-save --no-package-lock --ignore-scripts github:badlogic/pi-roam-automation#${COMMIT}`,
		);
	assert.ok(readFileSync(join(VENDORED, "FROM"), "utf8").includes(COMMIT));
});

it("V2 loads the contract, which names its kind and its selection", async () => {
	const { AutomationKind, Automations } = await import("../vendor/automation/contract.ts");
	assert.equal(AutomationKind.name, "badlogic.automation.schedule");
	assert.equal(Automations.name, "badlogic.automation.automations");
});

it("V3 needs no package, and only calendar/ imports the vendored folder", () => {
	const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
	assert.deepEqual([manifest.dependencies, manifest.optionalDependencies], [undefined, undefined]);
	assert.deepEqual(Object.keys(manifest.devDependencies), ["@earendil-works/pi-roam"]);

	const files = scripts();
	assert.ok(files.includes("calendar/vendor/automation/contract.ts") && files.includes("tasks/web.tsx"));
	const importers = (pattern: RegExp) => files.filter((file) => importsOf(file).some((from) => pattern.test(from)));
	assert.deepEqual(
		importers(/vendor\/automation/).filter((file) => !file.startsWith("calendar/")),
		[],
	);
	assert.deepEqual(
		importers(/^badlogic-automation(\/|$)/).filter((file) => !/(^|\/)(test|e2e|docs)\//.test(file)),
		[],
	);
});
