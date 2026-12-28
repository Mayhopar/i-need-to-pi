// The editor's colors are Pi's: every color plain names has one of Pi's in its place, and the panel hands over just the ones used.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { TOKENS } from "../look.ts";

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const look = file("look.css");
const plain = file("vendor/style.css");

describe("the editor's look", () => {
	it("has Pi's color for every color plain names", () => {
		const block = /\n\.artboard \{([^}]*)\}/.exec(plain)?.[1] ?? "";
		const named = [...block.matchAll(/^\s*(--[a-z-]+):/gm)].map(([, name]) => name!);
		assert.ok(named.length > 10);
		const own = /\.artboard \{([^}]*)\}/.exec(look)?.[1] ?? "";
		for (const name of named) assert.match(own, new RegExp(`${name}:[^;]*var\\(--semantic-`), name);
	});

	it("uses no color of its own", () => {
		const bare = look.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("[^"]*"\)/g, "");
		assert.deepEqual(bare.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi), null);
	});

	it("is handed every color it uses, and no other", () => {
		const used = new Set(look.match(/--semantic-[a-z-]+/g));
		assert.deepEqual([...used].sort(), [...TOKENS].sort());
	});
});
