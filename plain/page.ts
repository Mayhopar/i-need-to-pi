// The page plain runs on, whole: its styles and its script as they are in `vendor/`, and nothing else. Its own policy
// allows inline styles, which plain's boards are made of and Pi's page refuses, and one script, by its hash. A design
// comes in through the panel (`frame.ts`), never with the page.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import type { HttpRequest, HttpResponse } from "@earendil-works/pi-roam/v1/server";

/**
 * Every change is saved as it is made, so plain's Save would do nothing. And beside a chat the window can be narrower than
 * plain's bars, which then go smaller instead of out of sight.
 */
const OWN_STYLES =
	".artboard [data-action=save]{display:none}" + "@media (max-width:399px){.artboard>:is(header,.tools){zoom:.72}}";

/** Answers a request for the page, read from the plugin's folder at the first one. */
export function editorPage(): (request: HttpRequest) => Promise<HttpResponse> {
	let made: Promise<{ readonly body: string; readonly policy: string }> | undefined;
	return async (request) => {
		made ??= make();
		const { body, policy } = await made;
		const { framer } = request;
		const headers: Record<string, string> = {
			"Content-Security-Policy": `${policy}; frame-ancestors 'self'${framer === undefined ? "" : ` ${framer}`}`,
		};
		// It names no origin but the page's own, so with a framer around Pi's page the policy speaks alone.
		if (framer === undefined) headers["X-Frame-Options"] = "SAMEORIGIN";
		return { kind: "html", body, headers };
	};
}

async function make() {
	const [script, styles] = await Promise.all([
		readFile(pluginFile("vendor/main.js"), "utf8"),
		readFile(pluginFile("vendor/style.css"), "utf8"),
	]);
	const hash = createHash("sha256").update(script).digest("base64");
	return {
		body:
			'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plain</title>' +
			`<style>${styles}</style><style>${OWN_STYLES}</style></head><body><main></main><script>${script}</script></body></html>`,
		policy: [
			"default-src 'none'",
			`script-src 'sha256-${hash}'`,
			"style-src 'unsafe-inline'",
			"img-src data: blob:",
			"font-src data:",
			"base-uri 'none'",
			"form-action 'none'",
		].join("; "),
	};
}
