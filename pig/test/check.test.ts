// The agents' `check`, called from a script by an agent on a faux model, in a chat that works in a folder with designs.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { kit, ROOT, SKIP, world } from "./world.ts";

describe("check", { skip: SKIP }, () => {
	const [, testing, , , , worker] = kit!;
	let w: Awaited<ReturnType<typeof world>>;
	let h: Awaited<ReturnType<typeof testing.testHarness>>;

	before(async () => {
		w = await world();
		await mkdir(join(w.folder, "designs"));
		await writeFile(join(w.folder, "designs/good.html"), '<div title="A" style="width:10px;height:10px"></div>');
		await writeFile(join(w.folder, "designs/bad.html"), "<div>\n<button>Buy</button></div>");
		await writeFile(
			join(w.folder, "designs/large.html"),
			`<div style="width:10px"></div><!--${"a".repeat(8 * 1024 * 1024)}-->`,
		);
		h = await testing.testHarness(
			w.t,
			{ plugins: [ROOT, testing.builtInPlugin("environments"), testing.builtInPlugin("docs")], location: w.at },
			w.context,
		);
	});
	after(async () => {
		await h?.close(w.context);
		await w?.close();
	});

	/** What a script of the agent's returns. */
	const ran = async (code: string) => {
		h.respond([
			worker.fauxAssistantMessage([worker.fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			worker.fauxAssistantMessage([worker.fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Go.", w.context)).status, "done");
		return h.results().at(-1)!.text;
	};

	it("sends agents to the rules by a name that is there", async () => {
		const about = await ran('return await api("forktheseguys__pig__tools");');
		const [doc] = /forktheseguys\.pig:\w+/.exec(about) ?? [];
		assert.match(
			await ran(`return (await tools.pi__docs__tools__read({ doc: ${JSON.stringify(doc)} })).title;`),
			/Writing a design for Pig/,
		);
	});

	it("says whether a design opens in Pig, and what is wrong where", async () => {
		const call = (file: string) => `await tools.forktheseguys__pig__tools__check({ file: ${JSON.stringify(file)} })`;
		const code = `return [${["designs/good.html", join(w.folder, "designs/good.html"), "designs/bad.html", "designs/none.html", "designs/large.html"].map(call).join(", ")}]`;
		const text = await ran(code);
		assert.deepEqual(JSON.parse(text.slice(text.indexOf("["))), [
			{ opens: true },
			{ opens: true },
			{ opens: false, why: "Unsupported element · line 2, column 1" },
			{ opens: false, why: "There is no such file." },
			{ opens: false, why: "A design can’t be larger than 8 MB." },
		]);
		assert.deepEqual(w.t.errors, []);
	});
});
