// The designs in Pig's README: the ones its pictures and its film show, as an agent writes them.

const LOOK = "<style>:root{--brand:#245bdd;--ink:#17243b;--muted:#66748a;--line:#e3e8f0;--paper:#ffffff}</style>";

const plan = (name: string, price: string, words: string, button: string, more: string) =>
	`<div title="${name}" style="flex:1;padding:28px;display:flex;flex-direction:column;gap:16px;background-color:var(--paper);border-radius:14px;${more}"><span title="Plan" style="font-size:14px;font-weight:600">${name}</span><span title="Price" style="font-size:36px;font-weight:700">${price}</span><span title="About" style="font-size:14px;line-height:22px">${words}</span>${button}</div>`;

const QUIET =
	'<div title="Button" style="padding:12px;display:flex;justify-content:center;border-width:1px;border-style:solid;border-color:var(--line);border-radius:8px"><span style="font-size:14px;font-weight:600">Start</span></div>';

/** What the agent's second answer changes: the Pro card's looks. */
export const PLAIN_CARD = "border-width:1px;border-style:solid;border-color:var(--line)";
export const LOUD_CARD = "background-color:var(--ink);color:white;box-shadow:0px 16px 40px 0px #17243b40";

/** The pricing page of the film. */
export const PRICING = `${LOOK}
<template id="button"><div style="padding:12px;display:flex;justify-content:center;background-color:var(--brand);border-radius:8px;color:white"><span slot="label" style="font-size:14px;font-weight:600">Buy</span></div></template>
<div title="Pricing" style="width:760px;height:500px;padding:48px;display:flex;flex-direction:column;gap:32px;background-color:#f5f7fb;color:var(--ink);font-family:system-ui">
<div title="Intro" style="display:flex;flex-direction:column;gap:8px"><span title="Headline" style="font-size:36px;font-weight:700;letter-spacing:-1px">Simple pricing</span><span title="Line" style="font-size:15px;color:var(--muted)">Start free. Pay when your shop grows.</span></div>
<div title="Plans" style="display:flex;gap:20px;align-items:flex-start">
${plan("Free", "€0", "One shop, up to 20 products", QUIET, PLAIN_CARD)}
${plan("Pro", "€12", "Every product, share buttons, invoices", '<ui-use component="button" title="Go Pro" label="Go Pro"></ui-use>', PLAIN_CARD)}
</div></div>
`;

/** The second answer's exact edit: only the Pro card has this name. */
export const EDIT = {
	oldText: `<div title="Pro" style="flex:1;padding:28px;display:flex;flex-direction:column;gap:16px;background-color:var(--paper);border-radius:14px;${PLAIN_CARD}">`,
	newText: `<div title="Pro" style="flex:1;padding:28px;display:flex;flex-direction:column;gap:16px;border-radius:14px;${LOUD_CARD}">`,
};

const said = (text: string, size: number, more = "") =>
	`<span style="font-size:${size}px;line-height:${Math.round(size * 1.45)}px;${more}">${text}</span>`;
const picture = (data: string, size: number, name: string) =>
	`<div title="${name}" style="width:${size}px;height:${size}px;flex:none;border-radius:${Math.round(size * 0.22)}px;background-size:cover;background-position:center;background-image:url(data:image/webp;base64,${data})"></div>`;

/** An icon in its real sizes, before and after: `before` and `after` are pictures (WebP, base64). */
export function icons(before: string, after: string): string {
	const SIZES = [16, 20, 24, 32, 48, 64];
	const row = (name: string, data: string, ground: string, ink: string) =>
		`<div title="${name}" style="display:flex;align-items:center;gap:26px;padding:14px 24px;border-radius:14px;background-color:${ground};color:${ink}"><div title="Name" style="width:84px;flex:none">${said(name, 15, "font-weight:600")}</div>${SIZES.map((size) => picture(data, size, `${size} px`)).join("")}</div>`;
	return `<div title="Icon" style="width:560px;height:440px;padding:32px;display:flex;flex-direction:column;gap:16px;background-color:#f5f7fb;color:#17243b;font-family:system-ui">
<div title="Head" style="display:flex;flex-direction:column;gap:4px">${said("Icon at real size", 28, "font-weight:700;letter-spacing:-0.5px")}${said("16, 20, 24, 32, 48 and 64 pixels", 15, "color:#66748a")}</div>
${row("Before", before, "#151110", "#eae8e6")}
${row("After", after, "#151110", "#eae8e6")}
${row("On white", after, "#ffffff", "#17243b")}
</div>
`;
}

/** Words to go over: a headline in two versions, and the text under it. */
export const WORDS = `<style>:root{--ink:#17243b;--muted:#66748a;--card:#ffffff}</style>
<div title="Copy" style="width:560px;height:440px;padding:32px;display:flex;flex-direction:column;gap:14px;background-color:#f5f7fb;color:var(--ink);font-family:system-ui">
<div title="Head" style="display:flex;flex-direction:column;gap:4px">${said("Words to review", 28, "font-weight:700;letter-spacing:-0.5px")}${said("Change them right here", 15, "color:var(--muted)")}</div>
${[
	["Headline, A", "Sell more, type less"],
	["Headline, B", "Your shop, minus the paperwork"],
	["Line under it", "Free for 20 products. No card needed."],
]
	.map(
		([name, words]) =>
			`<div title="${name}" style="padding:14px 24px;display:flex;flex-direction:column;gap:4px;border-radius:14px;background-color:var(--card)">${said(name!, 13, "color:var(--muted)")}<span title="Words" style="font-size:22px;line-height:30px;font-weight:600">${words}</span></div>`,
	)
	.join("\n")}
</div>
`;
