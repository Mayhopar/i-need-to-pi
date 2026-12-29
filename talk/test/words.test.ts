import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forPi, partsOf, placeOf } from "../words.ts";

const OURS = ["https://pi.example", "http://localhost:4311"];
const [PI, CHAT] = ["01a2a2ff-413e-7241-b322-d980fe74cca2", "01a2b686-fd6b-7278-a6c1-31e9513dde49"];

describe("a message's parts", () => {
	it("finds code, fenced and inline, and leaves the rest as it is", () => {
		assert.deepEqual(partsOf("run `npm test`:\n```sh\nnpm test\n\necho `x`\n```\nok?", OURS), [
			{ kind: "text", text: "run " },
			{ kind: "code", text: "npm test", block: false },
			{ kind: "text", text: ":\n" },
			{ kind: "code", text: "npm test\n\necho `x`", block: true },
			{ kind: "text", text: "ok?" },
		]);
		assert.deepEqual(partsOf("```\nnever closed", OURS), [{ kind: "text", text: "```\nnever closed" }]);
		assert.deepEqual(partsOf("*not* bold, <b>nor this</b>", OURS), [
			{ kind: "text", text: "*not* bold, <b>nor this</b>" },
		]);
		assert.deepEqual(partsOf("", OURS), []);
	});

	it("knows this Pi's places from other links, and leaves a link in code alone", () => {
		const chat = `https://pi.example/w/${PI}/${CHAT}?app=pi.coding.app`;
		assert.deepEqual(partsOf(`see ${chat}, and (https://example.com/a).`, OURS), [
			{ kind: "text", text: "see " },
			{ kind: "place", href: chat, workspace: CHAT },
			{ kind: "text", text: ", and (" },
			{ kind: "link", href: "https://example.com/a" },
			{ kind: "text", text: ")." },
		]);
		assert.deepEqual(partsOf(`\`${chat}\``, OURS), [{ kind: "code", text: chat, block: false }]);
	});

	it("takes no other site's address for a place of this Pi", () => {
		assert.equal(placeOf(`https://pi.example.evil.com/w/${CHAT}`, OURS), undefined);
		assert.equal(placeOf(`https://evil.com/?https://pi.example/w/${CHAT}`, OURS), undefined);
		assert.equal(placeOf(`http://localhost:4311/at/w/${CHAT}/-/~settings`, OURS), CHAT);
		assert.equal(placeOf(`http://localhost:4311/w/${CHAT}`, OURS), CHAT);
		assert.equal(placeOf("https://pi.example/", OURS), undefined);
		// A document in a project is not its project.
		assert.equal(placeOf(`https://pi.example/w/${PI}/${CHAT}/t/${PI}`, OURS), undefined);
	});

	it("quotes what goes to Pi", () => {
		assert.equal(forPi("Kim", "one\n\ntwo"), "Kim wrote:\n\n> one\n>\n> two\n\n");
	});
});
