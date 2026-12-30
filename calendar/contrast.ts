// The ink that reads on a fill, with nothing of Pi in it. After `contrast.ts` of the owner's Calendar app, but where
// that goes by a limit of lightness, this takes whichever of black and white has more contrast: Facelift's blue in
// dark is lighter than his, and white on it is hard to read.

export type Rgb = { readonly r: number; readonly g: number; readonly b: number };

/** The channels of "#rrggbb" or "#rgb"; what is neither reads as black. */
export function hexToRgb(hex: string): Rgb {
	const digits = hex.replace("#", "").trim();
	const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits.slice(0, 6);
	const value = Number.parseInt(full, 16);
	if (Number.isNaN(value)) return { r: 0, g: 0, b: 0 };
	return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** How light a colour is, 0 to 1, as WCAG counts it. */
export function relativeLuminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex);
	const linear = (channel: number) => {
		const share = channel / 255;
		return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast of two colours, 1 to 21, as WCAG counts it. */
export function contrastOf(a: string, b: string): number {
	const [one, two] = [relativeLuminance(a), relativeLuminance(b)];
	return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** The ink on `fill` as "r, g, b", for an `rgba()` of any strength. */
export function inkChannels(fill: string): string {
	return contrastOf("#000000", fill) > contrastOf("#ffffff", fill) ? "0, 0, 0" : "255, 255, 255";
}

/** The ink on `fill` for text and marks. */
export function inkOn(fill: string): string {
	return `rgba(${inkChannels(fill)}, 0.95)`;
}
