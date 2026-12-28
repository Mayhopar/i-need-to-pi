// The page plain runs on, whole: its styles and its script as they are in `vendor/`, and over them Pi's look (`look.css`). Its own policy
// allows inline styles, which plain's boards are made of and Pi's page refuses, and one script, by its hash. A design
// comes in through the panel (`frame.ts`), never with the page.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import type { HttpRequest, HttpResponse } from "@earendil-works/pi-roam/v1/server";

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
	// With the line ends a browser reads: git may have given the files Windows' own, and the script's hash would be another's.
	const read = async (path: string) => (await readFile(pluginFile(path), "utf8")).replace(/\r\n?/g, "\n");
	const [script, styles, look] = await Promise.all([
		read("vendor/main.js"),
		read("vendor/style.css"),
		read("look.css"),
	]);
	const hash = createHash("sha256").update(script).digest("base64");
	return {
		body:
			'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pig</title>' +
			`<style>${styles}</style><style>${look}</style></head><body><main></main><script>${script}</script></body></html>`,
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
