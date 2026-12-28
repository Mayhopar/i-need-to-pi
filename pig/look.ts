// Pi's colors for the editor's page, which is a document of its own and has none of them: handed over as the page of Pi has
// them now, and again whenever they may have changed (the person's theme, the device's).

/** Pi's colors and shadows `look.css` draws with. */
export const TOKENS = [
	"--semantic-color-background-canvas",
	"--semantic-color-background-fill-ghost-neutral-active",
	"--semantic-color-background-fill-ghost-neutral-hover",
	"--semantic-color-background-fill-primary",
	"--semantic-color-background-fill-primary-hover",
	"--semantic-color-background-fill-secondary",
	"--semantic-color-background-surface",
	"--semantic-color-border-edge",
	"--semantic-color-border-information",
	"--semantic-color-border-secondary",
	"--semantic-color-focus-ring",
	"--semantic-color-text-information",
	"--semantic-color-text-negative",
	"--semantic-color-text-on-primary-fill",
	"--semantic-color-text-primary",
	"--semantic-color-text-secondary",
	"--semantic-shadow-popup",
] as const;

/** Gives `page` Pi's colors, now and at every change; the answer ends that. */
export function dress(page: Window): () => void {
	const from = document.documentElement;
	const to = page.document.documentElement;
	const device = matchMedia("(prefers-color-scheme: dark)");
	const copy = () => {
		const pi = getComputedStyle(from);
		for (const token of TOKENS) to.style.setProperty(token, pi.getPropertyValue(token));
		const scheme = from.dataset.colorScheme ?? (device.matches ? "dark" : "light");
		to.dataset.colorScheme = scheme;
		to.style.colorScheme = scheme;
	};
	copy();
	const root = new MutationObserver(copy);
	root.observe(from, { attributes: true, attributeFilter: ["data-color-scheme"] });
	device.addEventListener("change", copy);
	return () => {
		root.disconnect();
		device.removeEventListener("change", copy);
	};
}
