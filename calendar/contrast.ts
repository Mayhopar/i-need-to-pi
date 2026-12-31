// The ink that reads on a fill, with nothing of Pi in it. After `contrast.ts` of the owner's Calendar app, but where
// that goes by a limit of lightness, this takes whichever of black and white has more contrast: Facelift's blue in
// dark is lighter than his, and white on it is hard to read.

/** A colour's red, green and blue, each 0 to 255. */
export type Rgb = readonly [r: number, g: number, b: number];

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** How light a colour is, 0 to 1, as WCAG counts it. */
export function relativeLuminance([r, g, b]: Rgb): number {
	const linear = (channel: number) => {
		const share = channel / 255;
		return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast of two colours, 1 to 21, as WCAG counts it. */
export function contrastOf(a: Rgb, b: Rgb): number {
	const [one, two] = [relativeLuminance(a), relativeLuminance(b)];
	return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** The ink on `fill` as "r, g, b", for an `rgba()` of any strength. */
export function inkChannels(fill: Rgb): string {
	return (contrastOf(BLACK, fill) > contrastOf(WHITE, fill) ? BLACK : WHITE).join(", ");
}
