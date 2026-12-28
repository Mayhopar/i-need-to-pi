// The reader agents' designs are checked by, plain's own: what opens and what doesn't, and the rules' page, whose every
// example does what the page says.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { readerOf } from "../reader.ts";

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const why = readerOf(file("vendor/main.js"));

const board = (inside: string) => `<div title="Board" style="width:320px;height:200px">${inside}</div>`;

describe("plain's reader without a page", () => {
	it("opens boards of layers and texts", () => {
		assert.equal(why(board('<span style="font-size:14px;color:#17243b">Buy</span>')), undefined);
		assert.equal(why(""), undefined);
	});

	const refused: Record<string, string> = {
		"a button": board("<button>Buy</button>"),
		"a class": '<div class="card" style="width:10px"></div>',
		"a grid": board('<div style="display:grid"></div>'),
		rem: board('<div style="padding:1rem"></div>'),
		"rgba()": board('<div style="background-color:rgba(0,0,0,.5)"></div>'),
		"a gradient": board('<div style="background-image:linear-gradient(red,blue)"></div>'),
		"a script": `${board("")}<script>alert(1)</script>`,
		"a whole page": `<!doctype html><html><body>${board("")}</body></html>`,
	};
	for (const [what, html] of Object.entries(refused))
		it(`says where ${what} stands`, () => assert.match(why(html) ?? "it opens", /line \d+, column \d+$/));

	it("reads the characters' names agents use, and says where another stands", () => {
		assert.equal(why(board("<span>A&nbsp;&amp;&nbsp;B &copy; &rarr; &hellip; &#8364; AT&T</span>")), undefined);
		assert.match(why(board("<span>&nosuchname;</span>")) ?? "it opens", /line 1, column 59$/);
	});

	it("says a second line's place", () =>
		assert.match(why(`${board("")}\n${board("<p>Hi</p>")}`) ?? "", /line 2, column 53$/));
});

describe("the rules for agents", () => {
	const blocks = [...file("docs/format.md").matchAll(/^```html( refused)?\n([\s\S]*?)^```$/gm)];
	it("shows designs, and what doesn't open", () => {
		assert.ok(blocks.filter(([, refused]) => refused === undefined).length >= 4);
		assert.ok(blocks.some(([, refused]) => refused !== undefined));
	});
	for (const [index, [, refused, html]] of blocks.entries())
		it(`example ${index + 1} ${refused === undefined ? "opens" : "doesn't open"}`, () => {
			if (refused === undefined) assert.equal(why(html!), undefined);
			else assert.notEqual(why(html!), undefined);
		});
});
