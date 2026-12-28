import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileOf, nameOf } from "../names.ts";

describe("a design's name", () => {
	it("becomes its file's, and back", () => {
		assert.equal(fileOf("Pricing"), "Pricing.html");
		assert.equal(fileOf("  Pricing page 2 "), "Pricing page 2.html");
		assert.equal(fileOf("pricing.html"), "pricing.html");
		assert.equal(fileOf("Größe – neu"), "Größe – neu.html");
		assert.equal(nameOf("Pricing page 2.html"), "Pricing page 2");
	});
	it("is refused where a file can't have it, or it leads elsewhere", () => {
		for (const name of [
			"",
			"   ",
			".html",
			".hidden",
			"..",
			"../up",
			"a/b",
			"a\\b",
			"a:b",
			"a*",
			"a?",
			'a"',
			"<a>",
			"a|b",
			"a\nb",
		])
			assert.equal(fileOf(name), undefined, JSON.stringify(name));
		assert.equal(fileOf("a".repeat(81)), undefined);
		assert.equal(fileOf("a".repeat(80)), `${"a".repeat(80)}.html`);
	});
});
