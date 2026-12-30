import assert from "node:assert/strict";
import { it } from "node:test";
import { contrastOf, hexToRgb, inkChannels, inkOn, relativeLuminance } from "../contrast.ts";

const BLACK = "0, 0, 0";
const WHITE = "255, 255, 255";

it("reads colours of 6 and of 3 digits", () => {
	assert.deepEqual(hexToRgb("#2f6fdb"), { r: 0x2f, g: 0x6f, b: 0xdb });
	assert.deepEqual(hexToRgb("#fa0"), { r: 0xff, g: 0xaa, b: 0 });
});

it("measures contrast from 1 to 21, either way round", () => {
	assert.equal(relativeLuminance("#000000"), 0);
	assert.equal(contrastOf("#ffffff", "#ffffff"), 1);
	assert.equal(Math.round(contrastOf("#000000", "#ffffff")), 21);
	assert.equal(contrastOf("#ffffff", "#000000"), contrastOf("#000000", "#ffffff"));
});

it("takes black on white, white on the light theme's blue, and black on Facelift's dark blue", () => {
	assert.equal(inkChannels("#ffffff"), BLACK);
	assert.equal(inkChannels("#000000"), WHITE);
	assert.equal(inkChannels("#2f6fdb"), WHITE);
	assert.equal(inkChannels("#3aacde"), BLACK);
	assert.equal(inkOn("#3aacde"), "rgba(0, 0, 0, 0.95)");
	assert.equal(inkOn("#2f6fdb"), "rgba(255, 255, 255, 0.95)");
});

it("takes the ink with more contrast on every grey, never under 4.5 to 1", () => {
	for (let grey = 0; grey < 256; grey++) {
		const fill = `#${grey.toString(16).padStart(2, "0").repeat(3)}`;
		const [black, white] = [contrastOf("#000000", fill), contrastOf("#ffffff", fill)];
		assert.equal(inkChannels(fill), black > white ? BLACK : WHITE, fill);
		assert.ok(Math.max(black, white) >= 4.5, fill);
	}
});
