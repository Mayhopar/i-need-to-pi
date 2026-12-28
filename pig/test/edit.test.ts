import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applied, editOf, piecesOf } from "../edit.ts";

describe("an edit between two texts", () => {
	const pairs: readonly (readonly [string, string])[] = [
		["", ""],
		["", "abc"],
		["abc", ""],
		["left:8px", "left:40px"],
		["aaa", "aa"],
		["aa", "aaaa"],
		["one two three", "one 2 three"],
		["😀b", "😁b"],
		["same", "same"],
	];
	it("makes the one from the other", () => {
		for (const [before, after] of pairs) assert.equal(applied(before, editOf(before, after)), after);
	});
	it("holds only what changed", () => {
		assert.deepEqual(editOf("left:8px;top:8px", "left:40px;top:8px"), { start: 5, end: 6, text: "40" });
		assert.deepEqual(editOf("same", "same"), { start: 4, end: 4, text: "" });
	});
});

describe("a text in pieces", () => {
	it("is whole again when they are joined, none longer than asked", () => {
		for (const text of ["", "a", "abcdefg", "ab😀cd"]) {
			const pieces = piecesOf(text, 3);
			assert.equal(pieces.join(""), text);
			assert.ok(pieces.length >= 1 && pieces.every((piece) => piece.length <= 3));
		}
	});
	it("never cuts a character in two", () => {
		assert.deepEqual(piecesOf("ab😀cd", 3), ["ab", "😀c", "d"]);
	});
});
