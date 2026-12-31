import assert from "node:assert/strict";
import { it } from "node:test";
import { contrastOf, inkChannels, relativeLuminance } from "../contrast.ts";

const BLACK = [0, 0, 0] as const;
const WHITE = [255, 255, 255] as const;
const [INK, PAPER] = ["0, 0, 0", "255, 255, 255"];

it("measures contrast from 1 to 21, either way round", () => {
	assert.equal(relativeLuminance(BLACK), 0);
	assert.equal(contrastOf(WHITE, WHITE), 1);
	assert.equal(Math.round(contrastOf(BLACK, WHITE)), 21);
	assert.equal(contrastOf(WHITE, BLACK), contrastOf(BLACK, WHITE));
});

it("takes black on white, white on the light theme's blue, and black on Facelift's dark blue", () => {
	assert.equal(inkChannels(WHITE), INK);
	assert.equal(inkChannels(BLACK), PAPER);
	assert.equal(inkChannels([0x2f, 0x6f, 0xdb]), PAPER);
	assert.equal(inkChannels([0x3a, 0xac, 0xde]), INK);
});

it("takes the ink with more contrast on every grey, never under 4.5 to 1", () => {
	for (let grey = 0; grey < 256; grey++) {
		const fill = [grey, grey, grey] as const;
		const [black, white] = [contrastOf(BLACK, fill), contrastOf(WHITE, fill)];
		assert.equal(inkChannels(fill), black > white ? INK : PAPER, `${grey}`);
		assert.ok(Math.max(black, white) >= 4.5, `${grey}`);
	}
});
