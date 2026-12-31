// What a command does to a page, and what is kept of its console, errors and requests.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { createWriteStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Page, Request } from "./playwright.ts";
import type { Command, Panel, Place, Point, Region, Reply } from "./protocol.ts";

// Track requests from their start, not just their response: a request made during
// takeover can complete after the agent has been allowed back in.
export function diagnostics(page: Page, paused: () => boolean) {
	const panels: Record<Panel, string[]> = { console: [], errors: [], network: [] };
	const privatePanels: Record<Panel, string[]> = { console: [], errors: [], network: [] };
	const requests = new WeakMap<Request, boolean>();
	function record(panel: Panel, value: string) {
		const entries = (paused() ? privatePanels : panels)[panel];
		entries.push(value.slice(0, 2048));
		if (entries.length > 100) entries.shift();
	}
	function network(request: Request, status: string) {
		if (requests.get(request) === paused())
			record("network", `${request.method()} ${status} ${request.resourceType()} ${request.url()}`);
	}
	page.on("request", (request) => {
		requests.set(request, paused());
	});
	page.on("response", (response) => network(response.request(), String(response.status())));
	page.on("requestfailed", (request) => network(request, request.failure()?.errorText ?? "failed"));
	page.on("console", (message) => {
		record("console", `${message.type()}: ${message.text()}`);
		if (message.type() === "error") record("errors", message.text());
	});
	page.on("pageerror", (error) => record("errors", error.stack ?? error.message));
	return {
		read(panel: Panel) {
			return paused() ? panels[panel].concat(privatePanels[panel]).slice(-100) : panels[panel].slice();
		},
		clearPrivate() {
			for (const entries of Object.values(privatePanels)) entries.length = 0;
		},
	};
}

async function projectFile(folder: string, path: string, download: boolean) {
	const root = await realpath(folder);
	const target = resolve(folder, path);
	// Downloads are created exclusively, so canonicalize their existing parent.
	const file = download ? join(await realpath(dirname(target)), basename(target)) : await realpath(target);
	const local = relative(root, file);
	if (!local || isAbsolute(local) || local === ".." || local.startsWith(`..${sep}`))
		throw new Error("File must be inside the project folder");
	if (!download && !(await stat(file)).isFile()) throw new Error("Upload a regular file");
	return file;
}

function capture(page: Page, signal?: AbortSignal) {
	return page.screenshot({ type: "jpeg", quality: 85, signal }).then((image) => image.toString("base64"));
}

// Runs in the page. An element as it is: a form's fields stand in the way of its properties, `form.children` is the field
// with that name. So do a document's named elements in the way of its own.
function plain<Kind extends Node>(element: Kind): Kind {
	const get = (_: object, key: PropertyKey) => {
		const value = Reflect.get(Object.getPrototypeOf(element), key, element);
		return typeof value === "function" ? value.bind(element) : value;
	};
	return new Proxy({}, { get }) as Kind;
}

// Runs in the page. What an element is drawn in: the slot it was given to, its parent, the component whose shadow root it
// stands in, or the frame that shows its document. A closed shadow root and a frame of another origin tell nothing: what is
// in them counts as the component or the frame. What stands in a frame is no `instanceof` anything here.
function outerOf(element: Element, own: typeof plain): Element | null {
	const { assignedSlot, parentElement, parentNode } = own(element);
	if (assignedSlot || parentElement || !parentNode) return assignedSlot ?? parentElement;
	return own(parentNode as ShadowRoot).host ?? own(parentNode as Document).defaultView?.frameElement ?? null;
}

// Runs in the page. Where in the window a region of a document is: a frame's own begins at the frame's inner edge, and is
// as large as the frame is drawn.
function inWindow(document: Document, region: Region, own: typeof plain): Region {
	let { x, y, width, height } = region;
	for (let frame = document.defaultView?.frameElement; frame; ) {
		const { clientLeft, clientTop, offsetWidth, offsetHeight, ownerDocument } = own(frame as HTMLElement);
		const box = own(frame).getBoundingClientRect();
		const { paddingLeft, paddingTop } = getComputedStyle(frame);
		const across = offsetWidth ? box.width / offsetWidth : 1;
		const down = offsetHeight ? box.height / offsetHeight : 1;
		x = box.x + (clientLeft + Number.parseFloat(paddingLeft) + x) * across;
		y = box.y + (clientTop + Number.parseFloat(paddingTop) + y) * down;
		width *= across;
		height *= down;
		frame = ownerDocument.defaultView?.frameElement;
	}
	return { x, y, width, height };
}

// Runs in the page. What of the window shows an element: less than all of it inside a list that scrolls by itself, or a box
// that cuts off what is too large, or a frame.
function viewOf(element: Element, own: typeof plain, outer: typeof outerOf, placed: typeof inWindow): Region {
	const { ownerDocument: document } = own(element);
	const { innerWidth = 0, innerHeight = 0, frameElement } = document.defaultView ?? {};
	let [left, top, right, bottom] = [0, 0, innerWidth, innerHeight];
	let { position } = getComputedStyle(element);
	const root = document.documentElement;
	// An open popover, a modal dialog and what fills the screen lie above the page: nothing around them cuts them off.
	const isOnTop = (node: Element) => getComputedStyle(node).getPropertyValue("overlay") === "auto";
	// What makes a box place all that is in it, also what is fixed.
	const placing = [
		"transform",
		"translate",
		"rotate",
		"scale",
		"perspective",
		"filter",
		"backdrop-filter",
		"offset-path",
	];
	const announced = [...placing, "transform-style", "contain"];
	let below = element;
	for (
		let node = outer(element, own);
		node && node !== root && !isOnTop(below);
		below = node, node = outer(node, own)
	) {
		const style = getComputedStyle(node);
		// It has no box.
		if (style.display === "contents") continue;
		// An SVG and what is in it cut off nothing here: their client sizes are 0 or in units of their own. What is placed in
		// them is placed by them.
		if (own(node).namespaceURI === "http://www.w3.org/2000/svg") {
			position = style.position;
			continue;
		}
		const changes = style.willChange.split(", ");
		// Drawn apart from what is around it, it places what is in it and shows nothing of that outside.
		const apart = /paint|strict|content/.test(style.contain) || style.contentVisibility !== "visible";
		const moves =
			apart ||
			placing.some((name) => style.getPropertyValue(name) !== "none") ||
			style.transformStyle === "preserve-3d" ||
			style.contain.includes("layout") ||
			changes.some((name) => announced.includes(name));
		// What is placed by a box further out is not cut off by those between.
		if (position === "fixed" && !moves) continue;
		if (position === "absolute" && style.position === "static" && !moves && !changes.includes("position")) continue;
		position = style.position;
		if (style.display === "inline") continue;
		// The body's own scroll is the window's, unless the page around it has one.
		if (node === document.body && getComputedStyle(root).overflowX === "visible") continue;
		// Without a size it says nothing about what is seen.
		const { clientLeft, clientTop, clientWidth, clientHeight, offsetWidth, offsetHeight } = own(node as HTMLElement);
		if (clientWidth === 0 && clientHeight === 0) continue;
		const box = own(node).getBoundingClientRect();
		const across = offsetWidth ? box.width / offsetWidth : 1;
		const down = offsetHeight ? box.height / offsetHeight : 1;
		if (apart || style.overflowX !== "visible") {
			left = Math.max(left, box.x + clientLeft * across);
			right = Math.min(right, box.x + (clientLeft + clientWidth) * across);
		}
		if (apart || style.overflowY !== "visible") {
			top = Math.max(top, box.y + clientTop * down);
			bottom = Math.min(bottom, box.y + (clientTop + clientHeight) * down);
		}
	}
	const seen = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
	if (!frameElement) return seen;
	// What of the frame itself is seen shows no more than that.
	const [inner, around] = [placed(document, seen, own), viewOf(frameElement, own, outer, placed)];
	const x = Math.max(inner.x, around.x);
	const y = Math.max(inner.y, around.y);
	return {
		x,
		y,
		width: Math.max(0, Math.min(inner.x + inner.width, around.x + around.width) - x),
		height: Math.max(0, Math.min(inner.y + inner.height, around.y + around.height) - y),
	};
}

type Helpers = [view: typeof viewOf, own: typeof plain, outer: typeof outerOf, placed: typeof inWindow];

/** Runs `script` in the page, with these beside it: a function goes there alone, without what is around it here. */
const withView = <Argument, Result>(
	page: Page,
	script: (argument: Argument, ...helpers: Helpers) => Result,
	argument: Argument,
) =>
	page.evaluate(
		`(${script})(${JSON.stringify(argument)}, ${viewOf}, ${plain}, ${outerOf}, ${inWindow})`,
	) as Promise<Result>;

// Runs in the page. Return selected metadata rather than copying inputs or an entire DOM subtree.
function describeElement({ x, y, area }: Point & { area?: Region }, ...[view, own, outer, placed]: Helpers) {
	let element = document.elementFromPoint(x, y);
	if (!element) return;
	// The document names only the component or the frame. What was pressed in it, its own root knows, and so on inwards.
	const rootIn = (of: Element): ShadowRoot | Document | null => {
		const { shadowRoot, localName, contentDocument } = own(of as HTMLIFrameElement);
		return shadowRoot ?? (localName === "iframe" || localName === "frame" ? contentDocument : null);
	};
	for (let root = rootIn(element); root; root = rootIn(element)) {
		// A frame counts from its own corner, in its own size.
		const unit = placed(root.ownerDocument ?? (root as Document), { x: 0, y: 0, width: 1, height: 1 }, own);
		const inner = root.elementFromPoint((x - unit.x) / unit.width, (y - unit.y) / unit.height);
		if (!inner || own(inner).getRootNode() !== root) break;
		element = inner;
	}
	/** One selector for each shadow root and each frame on the way, joined as Playwright reads it. */
	function selectorOf(of: Element): string {
		const root = own(of).getRootNode() as Document | ShadowRoot;
		const { host } = own(root as ShadowRoot);
		const frame = own(root as Document).defaultView?.frameElement;
		const path: string[] = [];
		let node: Element | null = of;
		while (node) {
			// An id that several have means the first of them.
			const { id, localName, parentElement: parent }: Element = own(node);
			if (id && root.getElementById(id) === node) {
				path.unshift(`#${CSS.escape(id)}`);
				break;
			}
			const siblings = parent ? own(parent).children : host && root.children;
			const index = siblings ? Array.from(siblings).indexOf(node) + 1 : 0;
			path.unshift(CSS.escape(localName) + (index ? `:nth-child(${index})` : ""));
			// Without it Playwright would also look in the components within this one.
			if (!parent && host) path.unshift(":scope");
			node = parent;
		}
		const way = host
			? `${selectorOf(host)} >> `
			: frame
				? `${selectorOf(frame)} >> internal:control=enter-frame >> `
				: "";
		return way + path.join(" > ");
	}
	/** The words of an element: those of a component are in its shadow root, or were given to its slots from outside. */
	function textOf(of: Element) {
		const { textContent, shadowRoot, getRootNode } = own(of);
		if (!shadowRoot && !own(getRootNode() as ShadowRoot).host) return textContent?.trim().slice(0, 300);
		let text = "";
		const add = (node: Node) => {
			if (text.length >= 300) return;
			if (node.nodeType === Node.TEXT_NODE) text = (text + (node as Text).data).trimStart();
			if (node.nodeType !== Node.ELEMENT_NODE) return;
			const { matches, assignedNodes, shadowRoot, childNodes } = own(node as HTMLSlotElement);
			if (matches("style, script")) return;
			const given = assignedNodes?.() ?? [];
			for (const child of given.length ? given : (shadowRoot?.childNodes ?? childNodes)) add(child);
		};
		add(of);
		return text.trim().slice(0, 300);
	}
	const style = getComputedStyle(element);
	const styles = Object.fromEntries(
		[
			"display",
			"position",
			"color",
			"background-color",
			"font-family",
			"font-size",
			"font-weight",
			"line-height",
			"padding",
			"margin",
			"gap",
			"border",
			"border-radius",
			"width",
			"height",
		].map((key) => [key, style.getPropertyValue(key)]),
	);
	// What has no box of its own (`display: contents`) is where the one around it is.
	let held = element;
	const boxOf = (of: Element) => placed(own(of).ownerDocument, own(of).getBoundingClientRect(), own);
	const around = (of: Element) => outer(of, own) ?? of;
	const isEmpty = ({ width, height }: Region) => width === 0 && height === 0;
	while (around(held) !== held && isEmpty(boxOf(held))) held = around(held);
	const region = boxOf(held);
	/** The address in the frame it stands in, if it is in one. */
	const frameOf = (of: Element) => {
		const { defaultView, URL } = own(of).ownerDocument;
		return defaultView?.frameElement ? URL : undefined;
	};
	const { localName, getAttribute } = own(element);
	const details = {
		selector: selectorOf(element),
		frame: frameOf(element),
		tag: localName,
		classes: getAttribute("class"),
		role: getAttribute("role"),
		label: getAttribute("aria-label"),
		text: textOf(element),
	};
	const scroll = { x: window.scrollX, y: window.scrollY };
	// An area drawn around a list is on what is around the list, not on the row in its middle.
	const holds = (seen: Region, { x, y, width, height }: Region) =>
		x >= seen.x && y >= seen.y && x + width <= seen.x + seen.width && y + height <= seen.y + seen.height;
	while (area && around(held) !== held && (isEmpty(boxOf(held)) || !holds(view(held, own, outer, placed), area)))
		held = around(held);
	const { x: atX, y: atY } = boxOf(held);
	const anchor = { selector: selectorOf(held), at: { x: atX, y: atY }, frame: frameOf(held) };
	return { anchor, element: JSON.stringify(details), region, styles, scroll };
}

// Runs in the page. A comment stays with its element, also in a list that scrolls by itself or in a bar that doesn't move.
function placesOf(selectors: string[], ...[view, own, outer, placed]: Helpers) {
	const places: Record<string, Place | null> = {};
	for (const selector of selectors) {
		let element: Element | null = null;
		try {
			// What stands before each ">>" is a component, and the rest is in its shadow root, or in a frame if that is said.
			let root: ParentNode | null = document;
			for (const part of selector.split(" >> ")) {
				if (part === "internal:control=enter-frame") {
					root = element && own(element as HTMLIFrameElement).contentDocument;
					continue;
				}
				// To the browser itself a shadow root is no `:scope`: the component around it is the `:host`.
				element = root?.querySelector(part.replace(/^:scope/, ":host")) ?? null;
				root = element && own(element).shadowRoot;
			}
		} catch {
			// No answer about this one: its pin goes by the scroll.
			continue;
		}
		if (!element) {
			places[selector] = null;
			continue;
		}
		const { ownerDocument, getBoundingClientRect } = own(element);
		const { x, y, width, height } = placed(ownerDocument, getBoundingClientRect(), own);
		const frame = ownerDocument.defaultView?.frameElement ? { frame: ownerDocument.URL } : {};
		places[selector] = width || height ? { x, y, view: view(element, own, outer, placed), ...frame } : null;
	}
	return places;
}

/** Where these elements are now. */
export const elementPlaces = (page: Page, selectors: string[]) => withView(page, placesOf, selectors);

function selectedRegion(point: Point & Partial<Region>, element?: Region): Region {
	if (point.width && point.height) return { x: point.x, y: point.y, width: point.width, height: point.height };
	if (!element) throw new Error("No element at this point");
	return element;
}

/** `tab`: the page, and the address of what is in front there. */
export async function pageAction(
	tab: { readonly page: Page; url(): string },
	command: Command,
	folder: string,
	signal?: AbortSignal,
): Promise<Reply> {
	const { page } = tab;
	const navigation = { waitUntil: "domcontentloaded", signal } as const;
	switch (command.action) {
		case "new":
		case "navigate": {
			if (!command.url) break;
			const url = new URL(command.url);
			if (!["http:", "https:"].includes(url.protocol) && url.href !== "about:blank")
				throw new Error("Only HTTP and HTTPS URLs are allowed");
			await page.goto(url.href, navigation);
			break;
		}
		case "back":
			await page.goBack(navigation);
			break;
		case "forward":
			await page.goForward(navigation);
			break;
		case "reload":
			await page.reload(navigation);
			break;
		case "click":
			await page.locator(command.selector).click({ signal });
			break;
		case "fill":
			await page.locator(command.selector).fill(command.text, { signal });
			break;
		case "type":
			await page.keyboard.type(command.text);
			break;
		case "key":
			await page.keyboard.press(command.key);
			break;
		case "mouse": {
			const { x, y, event, button } = command;
			if (event === "click") await page.mouse.click(x, y, { button });
			else {
				await page.mouse.move(x, y);
				signal?.throwIfAborted();
				if (event === "down") await page.mouse.down({ button });
				if (event === "up") await page.mouse.up({ button });
			}
			break;
		}
		case "scroll":
			if (command.x !== undefined && command.y !== undefined) await page.mouse.move(command.x, command.y);
			signal?.throwIfAborted();
			await page.mouse.wheel(command.dx, command.dy);
			break;
		case "evaluate":
			return { result: await page.evaluate(command.script) };
		case "screenshot":
			return { screenshot: await capture(page, signal) };
		case "read":
			return { result: await page.ariaSnapshot({ signal }) };
		case "inspect":
		case "annotate": {
			const { x, y } = command;
			const { width = 0, height = 0 } = command.action === "annotate" ? command : {};
			const info = await withView(page, describeElement, {
				x: x + width / 2,
				y: y + height / 2,
				area: width && height ? { x, y, width, height } : undefined,
			});
			if (command.action === "inspect")
				return {
					result: info
						? `${info.element}\n${JSON.stringify({ region: info.region, styles: info.styles }, null, 2)}`
						: "No element at this point",
				};
			const region = selectedRegion(command, info?.region);
			return {
				anchor: info?.anchor,
				annotation: {
					element: info?.element,
					styles: info?.styles,
					scroll: info?.scroll,
					region,
					viewport: page.viewportSize()!,
					url: tab.url(),
					comment: "",
					screenshot: await capture(page, signal),
				},
			};
		}
		case "upload": {
			const path = await projectFile(folder, command.path, false);
			await page.locator(command.selector).setInputFiles(path, { signal });
			break;
		}
		case "download": {
			const path = await projectFile(folder, command.path, true);
			const [download] = await Promise.all([
				page.waitForEvent("download", { signal }),
				page.locator(command.selector).click({ signal }),
			]);
			const source = await download.createReadStream();
			signal?.throwIfAborted();
			await pipeline(source, createWriteStream(path, { flags: "wx" }), { signal });
			break;
		}
		default:
			throw new Error(`Unknown page action: ${command.action}`);
	}
	return { result: tab.url() };
}
