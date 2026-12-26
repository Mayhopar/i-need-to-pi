import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { newer, releaseOf } from "../release.ts";

const CHANGELOG = `# Changelog

## [1.11.0]

- Search in the task board.

## [1.10.0]

- Two areas made one.
- Mark a chat
  as unread.
- A third thing.

## [1.9.0]

- The version at the sidebar's foot.
`;

it("tells which version is newer", () => {
	assert.ok(newer("1.10.0", "1.9.0"));
	assert.ok(newer("2.0.0", "1.99.99"));
	assert.ok(!newer("1.9.0", "1.9.0"));
	assert.ok(!newer("1.9.0", "1.10.0"));
});

it("reads the newest version and what changed since the running one, newest first", () => {
	assert.deepEqual(releaseOf(CHANGELOG, "1.10.0"), { version: "1.11.0", notes: ["Search in the task board."] });
	assert.deepEqual(releaseOf(CHANGELOG, "1.9.0"), {
		version: "1.11.0",
		notes: ["Search in the task board.", "Two areas made one.", "Mark a chat as unread."],
	});
	// Windows line ends, a date after the number, no blank lines.
	assert.deepEqual(releaseOf("## [2.0.0] - 2027-01-01\r\n- One.\r\n- Two.\r\n", "1.9.0"), {
		version: "2.0.0",
		notes: ["One.", "Two."],
	});
});

it("stops at the running version, also with higher numbers below it", () => {
	// The bundle went from 1.8.0 to 0.0.3.
	const again = "## [0.0.4]\n- New.\n\n## [0.0.3]\n- The card.\n\n## [1.8.0]\n- Old.\n";
	assert.deepEqual(releaseOf(again, "0.0.3"), { version: "0.0.4", notes: ["New."] });
	assert.equal(releaseOf(again, "0.0.4"), null);
});

it("reads no release from anything else", () => {
	for (const text of ["", "404: Not Found", "<!doctype html><h2>[1.2.3]</h2>", "## [Unreleased]\n\n- Soon.\n"])
		assert.equal(releaseOf(text, "1.9.0"), null, text);
	// The running version and older ones are no news.
	assert.equal(releaseOf(CHANGELOG, "1.11.0"), null);
	assert.equal(releaseOf(CHANGELOG, "1.12.0"), null);
});

it("keeps an odd changelog's lines short", () => {
	const { notes } = releaseOf(`## [2.0.0]\n- ${"x".repeat(5000)}\n`, "1.9.0")!;
	assert.equal(notes[0]!.length, 300);
});

it("has one number for the bundle", async () => {
	const root = join(import.meta.dirname, "../..");
	const version = async (file: string) => JSON.parse(await readFile(join(root, file), "utf8")).version;
	const bundle = await version("package.json");
	assert.equal(await version("version/plugin.json"), bundle);
	assert.equal(releaseOf(await readFile(join(root, "version/CHANGELOG.md"), "utf8"), "0.0.0")?.version, bundle);
});
