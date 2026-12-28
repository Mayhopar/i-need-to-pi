// Talk in a real page: Pi Roam's test server and a headless Chromium signed in as the owner, the other person a device
// of its own on the same server (kit.ts). Skipped unless asked for:
//
//   PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> \
//     node --import @earendil-works/pi-roam/v1/testing/register --test talk/test/page.test.ts
//
// `TALK_WITH` ("facelift,framelift") loads others of the bundle beside it. `TALK_SHOTS` (a folder) keeps screenshots.

import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { after, afterEach, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Device, hostList, numberOf } from "../devices.ts";
import { begin, type Line, markOwn, thisDevice } from "../line.ts";
import { devicesOn, kit, type Owned } from "./kit.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** Talk alone, or with the bundle's plugins named in `TALK_WITH` ("facelift,framelift"). */
const coding = (await import("@earendil-works/pi-roam/v1/coding").catch(() => null))!;
const PLUGINS = ["talk", ...(process.env.TALK_WITH?.split(",") ?? [])].map((name) => here(`../../${name}/`));
const SHOTS = process.env.TALK_SHOTS;
const skip = kit === null ? "Pi Roam and its Node are needed" : kit[1].BROWSER_SKIP;

/** The element of `selector` whose words include `words`. */
const saying = (selector: string, words: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(words)}))`;

type Page = Awaited<ReturnType<NonNullable<typeof kit>[1]["openPage"]>>;

/** Redeems the open invite of `thing` for whom the page is signed in as, as the invite's page does. */
async function giveInvite(page: Page, by: Owned, thing: ThingId): Promise<void> {
	const [v1, , server] = kit!;
	const { url } = await by.contacts.link({ thing }, by.ctx);
	const link = url.slice(url.search(/[#/][^#/]*$/) + 1);
	await page.server.host.root(async (ctx) => {
		const people = await ctx.get(server.People, {});
		const done = await people.redeemInvite({ link, person: page.as.person }, ctx);
		assert.equal(done.kind, "joined", JSON.stringify(done));
	}, v1.BACKGROUND_CONTEXT);
}

/** Makes a wait that never ends say what it waited for, and leave a picture. */
function hurried(page: Page, shot: (name: string) => Promise<void>): void {
	const wait = page.browser.wait.bind(page.browser);
	page.browser.wait = async (expression) => {
		let late: NodeJS.Timeout | undefined;
		const timeout = new Promise<never>((_resolve, reject) => {
			late = setTimeout(() => {
				void shot("0-late").finally(() => reject(new Error(`waited for ${expression}`)));
			}, 15_000);
		});
		await Promise.race([wait(expression), timeout]).finally(() => clearTimeout(late));
	};
}

for (const look of ["desktop-light", "desktop-dark"] as const) {
	describe(`Talk on a page (${look})`, { skip }, () => {
		const [v1, testing, server, sessions] = kit!;
		const context = v1.BACKGROUND_CONTEXT;
		let page: Awaited<ReturnType<typeof testing.openPage>>;
		let people: ReturnType<typeof devicesOn>;
		let kim: Owned;
		let hers: Line;
		let thing: ThingId;
		const shot = async (name: string) => {
			if (SHOTS !== undefined) await page.browser.screenshot(`${SHOTS}/${look}-${name}.png`);
		};
		const press = async (selector: string, words: string) => {
			await page.browser.wait(`${saying(selector, words)} !== undefined`);
			await page.browser.evaluate(
				`document.querySelectorAll("[data-test-press]").forEach((e) => e.removeAttribute("data-test-press"))`,
			);
			await page.browser.evaluate(`${saying(selector, words)}.setAttribute("data-test-press", "")`);
			await page.browser.settled("[data-test-press]");
			await page.browser.click("[data-test-press]");
		};
		const until = async (what: string, check: () => boolean | undefined) => {
			const end = Date.now() + 15_000;
			while (check() !== true) {
				if (Date.now() > end) assert.fail(`waited for ${what}; ${people.errors.map(String).join("; ")}`);
				await new Promise((resolve) => setTimeout(resolve, 30));
			}
		};
		const chats: Record<string, WorkspaceId> = {};
		/** An agent chat in Global. */
		const makeChat = async (name: string) => {
			const workspace = await people.pi();
			const provider = await testing.testModelProvider(
				page.server,
				{ workspace, by: page.as, script: ["Here."] },
				context,
			);
			const model = { provider, model: testing.ids.model("faux-1"), thinking: "off" } as const;
			const by = { kind: "person", person: page.as.person } as const;
			return page.server.host.root(async (ctx) => {
				const things = await ctx.get(server.Things, {});
				const made = { workspace, name, input: { model }, by };
				return (await server.makeWorkspace(things, sessions.SessionWorkspace, made, ctx)).workspace;
			}, context);
		};
		const open = async () => {
			await press("[data-talk-contacts] a", "Kim");
			await page.browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
		};

		before(async () => {
			page = await testing.openPage(
				{
					plugins: [...PLUGINS, testing.TEST_MODEL_PROVIDER],
					as: testing.owner,
					viewport: testing.DESKTOP,
					colorScheme: look.endsWith("dark") ? "dark" : "light",
				},
				context,
			);
			people = devicesOn(page.server);
			hurried(page, shot);
			for (const name of ["Deploy fix", "Landing page"]) chats[name] = await makeChat(name);
			await page.server.host.root(async (ctx) => {
				const things = await ctx.get(server.Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				const input = { folder: testing.ids.folder(tmpdir()) };
				await server.makeWorkspace(
					things,
					coding.Project,
					{ workspace: await people.pi(), name: "Shop", input, by },
					ctx,
				);
			}, context);
			await page.open("/?app=pi.coding.app");
		});
		after(async () => {
			await people?.close();
			await page?.close(context);
		});

		it("adds a contact: the recovery code once, then a link", async () => {
			const { browser } = page;
			await browser.wait(`document.querySelector("[data-talk-plus]") !== null`);
			await shot("1-no-contact");
			await browser.click("[data-talk-plus]");
			await browser.settled("[data-talk-add]");
			await browser.click("[data-talk-add]");
			await browser.wait(`document.querySelector("[data-talk-begin]") !== null`);
			await shot("2-begin");
			await browser.click("[data-talk-begin]");
			await browser.wait(`document.querySelector("[data-talk-code]") !== null`);
			assert.match(await browser.text("[data-talk-code]"), /^([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/);
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-talk-continue]").disabled || document.querySelector("[data-talk-continue]").getAttribute("aria-disabled") === "true"`,
				),
				true,
			);
			await shot("3-code");
			await browser.click("[data-talk-saved]");
			await browser.click("[data-talk-continue]");
			await browser.type("[data-talk-name]", "Kim");
			await shot("4-who");
			await browser.click("[data-talk-invite]");
			await browser.wait(`document.querySelector("[data-talk-link]") !== null`);
			await shot("5-link");
			const url = (await browser.evaluate(`document.querySelector("[data-talk-link]").dataset.talkLink`)) as string;
			assert.match(url, /^http/);
			await browser.click("[data-talk-done]");
			await browser.wait(`${saying("[data-talk-contact]", "Kim")}?.textContent.includes("Invited") === true`);
			await shot("6-invited");
			thing = (await browser.evaluate(
				`document.querySelector("[data-talk-contact]").dataset.talkContact`,
			)) as ThingId;
			// Not among Global's own things.
			assert.equal(
				await browser.evaluate(
					`[...document.querySelectorAll("a[data-coding-thing]")].some((e) => e.checkVisibility())`,
				),
				false,
			);
			kim = await people.device(await people.joins(url, "Kim"), "Firefox on Linux");
			await people.enters(kim, thing);
			hers = await kim.line(thing);
			await browser.wait(`${saying("[data-talk-contact]", "Kim")}?.textContent.includes("Invited") === false`);
		});

		it("both write and read, without a reload", async () => {
			const { browser } = page;
			await open();
			await shot("7-empty");
			await until("her side ready", () => hers.state.kind === "ready");
			await hers.send("is the deploy up?");
			await browser.wait(`${saying("[data-talk-message]", "is the deploy up?")} !== undefined`);
			await browser.type('[data-talk] [role="textbox"]', "yes, `npm run deploy` five minutes ago");
			await browser.enter();
			await until("his answer", () => hers.state.messages.at(-1)?.text === "yes, `npm run deploy` five minutes ago");
			await browser.wait(
				`document.querySelector('[data-talk-message][data-mine] code')?.textContent === "npm run deploy"`,
			);
			await hers.send(
				"```ts\nconst ready: boolean = true;\nawait ship({ to: 'production', by: 'kim' });\n```\nthis is what I ran",
			);
			await hers.send("see https://example.com/log and tell me");
			await browser.wait(`document.querySelector('[data-talk-message] pre') !== null`);
			await browser.wait(`document.querySelector('[data-talk-message] a[href="https://example.com/log"]') !== null`);
			await shot("8-messages");
		});

		/** Oleg's page elsewhere: the contact's dot, and gone once read. */
		it("marks what is unread, until it is read, and keeps what was being written", async () => {
			const { browser } = page;
			await browser.type('[data-talk] [role="textbox"]', "half a thou");
			assert.equal(
				await browser.evaluate(
					`getComputedStyle(document.querySelector("[data-talk-message] div div")).userSelect`,
				),
				"text",
			);
			await press("a[data-coding-row]", "Deploy fix");
			await browser.wait(`document.querySelector("[data-talk]") === null`);
			await hers.send("one more thing");
			await browser.wait(`document.querySelector("[data-talk-unread]") !== null`);
			await shot("9-unread");
			await open();
			await browser.wait(`document.querySelector("[data-talk-unread]") === null`);
			await browser.wait(`document.querySelector('[data-talk] [role="textbox"]')?.textContent === "half a thou"`);
			await browser.enter();
			await until("the rest of it", () => hers.state.messages.at(-1)?.text.startsWith("half a thou"));
		});

		it("sends a pasted picture, and shows hers", async () => {
			const { browser } = page;
			const permissions = ["clipboardReadWrite", "clipboardSanitizedWrite"];
			// Pi Roam 1.10's test browser has the page's calls alone, which do as well.
			const call = (browser.callBrowser ?? browser.call).bind(browser);
			await call("Browser.grantPermissions", {
				...{ permissions, origin: page.origin, browserContextId: browser.context },
			});
			await browser.evaluate(`(async () => {
				const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
				const draw = canvas.getContext("2d");
				draw.fillStyle = "#3b82f6"; draw.fillRect(0, 0, 640, 360);
				draw.fillStyle = "#fff"; draw.font = "48px sans-serif"; draw.fillText("Screenshot", 190, 195);
				const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
			})()`);
			await browser.click('[data-talk] [role="textbox"]');
			// The browser's own paste, as the keys give it.
			const v = { key: "v", code: "KeyV", modifiers: 4, commands: ["paste"] };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...v });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...v });
			await browser.wait(`document.querySelector("[data-talk-draft] img") !== null`);
			await browser.type('[data-talk] [role="textbox"]', "like this");
			await browser.enter();
			await until("the picture", () => hers.state.messages.at(-1)?.pictures.length === 1);
			const message = hers.state.messages.at(-1)!;
			assert.deepEqual([message.text, message.pictures[0]!.width], ["like this", 640]);
			const bytes = await hers.picture(message, message.pictures[0]!);
			await hers.send("", [{ type: "image/png", width: 640, height: 360, bytes }]);
			await browser.wait(
				`[...document.querySelectorAll("[data-talk-picture] img")].filter((e) => e.complete && e.naturalWidth === 640).length === 2`,
			);
			await shot("10-pictures");
		});

		it("lets a new device of hers in, and shows the code to check", async () => {
			const { browser } = page;
			const other = await people.device(kim.who, "Safari on iPhone");
			const line = await other.line(thing);
			await browser.wait(
				`document.querySelector("[data-talk-ask]")?.textContent.includes("Safari on iPhone") === true`,
			);
			// The number it shows is the one to compare here.
			await until("its number", () => line.state.number !== undefined);
			await browser.wait(
				`document.querySelector("[data-talk-ask] [data-talk-number]")?.textContent === ${JSON.stringify(line.state.number)}`,
			);
			await new Promise((resolve) => setTimeout(resolve, 400));
			await shot("11-new-device");
			await browser.click("[data-talk-ask] [data-talk-allow]");
			await until("the phone let in", () => line.state.kind === "ready" && line.state.messages.length > 3);
			await browser.wait(`document.querySelector("[data-talk-ask]") === null`);
			await browser.click("[data-talk-top-more]");
			await browser.settled("[data-talk-check]");
			await browser.click("[data-talk-check]");
			await browser.wait(`document.querySelector("[data-talk-digits]") !== null`);
			assert.equal(await browser.text("[data-talk-digits]"), hers.state.digits);
			await shot("12-check");
			await browser.escape();
			await browser.wait(`document.querySelector("[data-talk-digits]") === null`);
		});

		it("a device refused can be let in after all, and one can be taken out", async () => {
			const { browser } = page;
			const tablet = await (await people.device(kim.who, "Tablet")).line(thing);
			await browser.wait(`document.querySelector("[data-talk-ask]")?.textContent.includes("Tablet") === true`);
			await browser.click("[data-talk-ask] [data-talk-refuse]");
			await until("it refused", () => tablet.state.kind === "refused");
			await browser.click("[data-talk-top-more]");
			await press('[role="menuitem"]', "Devices…");
			const line = (name: string) => saying("[data-talk-device]", name);
			await browser.wait(`${line("Tablet")} !== undefined`);
			await browser.evaluate(
				`${line("Tablet")}.querySelector("[data-talk-allow]").setAttribute("data-test-allow", "")`,
			);
			await browser.click("[data-test-allow]");
			await until("it let in", () => tablet.state.kind === "ready");
			await browser.wait(`${line("Tablet")}?.querySelector("[data-talk-take-out]") !== null`);
			await shot("12b-devices");
			await browser.evaluate(
				`${line("Tablet")}.querySelector("[data-talk-take-out]").setAttribute("data-test-out", "")`,
			);
			await browser.click("[data-test-out]");
			await browser.wait(`document.querySelector("[data-things-confirm-popover]") !== null`);
			await press("[data-things-confirm-popover] button", "Remove");
			await until("it out", () => tablet.state.kind === "out");
			await browser.wait(`document.querySelector("[data-things-confirm-popover]") === null`);
			await browser.escape();
			await browser.wait(`document.querySelector("[data-talk-device]") === null`);
		});

		const roleIn = (chat: string) =>
			page.server.host.root(async (ctx) => {
				const things = await ctx.get(server.Things, {});
				const callerKey = server.callerKey(kim.who);
				const place = chats[chat]!;
				const answer = await things.answerOf({ workspace: place, thing: place, callerKey }, ctx);
				return answer?.ticks.includes("move") ? "editor" : answer?.ticks.includes("present") ? "in" : "out";
			}, context);

		it("a contact dragged onto a chat shares it, once Share is pressed", async () => {
			const { browser } = page;
			const kimRow = "[data-talk-contact] a";
			const row = async (name: string) => {
				await browser.evaluate(
					`${saying("[data-coding-item-of]", name)}.setAttribute("data-test-row", ${JSON.stringify(name)})`,
				);
				return browser.box(`[data-test-row="${name}"]`);
			};
			const landing = { ...(await row("Landing page")) };
			// Past the sidebar and onto its other parts: nothing.
			await browser.drag(kimRow, 700, 300, async () => {
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-drop]")`), null);
			});
			// Let go once the frame is around that chat: the browser follows the pointer a step behind.
			const over = async () => {
				const move = { type: "mouseMoved", x: landing.x + 62, y: landing.y + 12, button: "left", buttons: 1 };
				await browser.call("Input.dispatchMouseEvent", move);
				await browser.wait(
					`Math.abs((document.querySelector("[data-talk-drop]")?.getBoundingClientRect().top ?? -99) - ${landing.y}) < 3`,
				);
			};
			await browser.drag(kimRow, landing.x + 60, landing.y + 12, async () => {
				await over();
				await shot("13-dragging");
			});
			await browser.wait(`document.querySelector("[data-talk-share]") !== null`);
			await browser.wait(`document.querySelector("[data-talk-drop]") === null`);
			assert.equal(await browser.text("[data-talk-share-who]"), "Kim");
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-talk-role="participant"] [role="radio"]').getAttribute("aria-checked")`,
				),
				"true",
			);
			await shot("14-share");
			assert.equal(await roleIn("Landing page"), "out");
			await browser.click("[data-talk-share]");
			await browser.wait(`document.querySelector("[data-talk-share]") === null`);
			assert.equal(await roleIn("Landing page"), "in");

			// A project takes no drop, a pinned chat does.
			const project = await row("Shop");
			await browser.drag(kimRow, project.x + 60, project.y + 12, async () => {
				await new Promise((resolve) => setTimeout(resolve, 200));
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-drop]")`), null);
			});
			assert.equal(await browser.evaluate(`document.querySelector("[data-talk-share]")`), null);
			await browser.evaluate(
				`${saying("[data-coding-item-of]", "Deploy fix")}.querySelector("[data-coding-more]").setAttribute("data-test-more", "")`,
			);
			await browser.click("[data-test-more]");
			await press('[role="menuitem"]', "Pin");
			await browser.wait(`document.querySelector("[data-coding-pinned-item]") !== null`);
			const pinned = await browser.box("[data-coding-pinned-item]");
			await browser.drag(kimRow, pinned.x + 60, pinned.y + 12, async () => {
				const move = { type: "mouseMoved", x: pinned.x + 62, y: pinned.y + 12, button: "left", buttons: 1 };
				await browser.call("Input.dispatchMouseEvent", move);
				await browser.wait(
					`Math.abs((document.querySelector("[data-talk-drop]")?.getBoundingClientRect().top ?? -99) - ${pinned.y}) < 3`,
				);
			});
			await browser.wait(`document.querySelector("[data-talk-share]") !== null`);
			// Left without Share: nothing is shared.
			await browser.escape();
			await browser.wait(`document.querySelector("[data-talk-share]") === null`);
			assert.equal(await roleIn("Deploy fix"), "out");
			const moved = await row("Landing page");
			landing.y = moved.y;

			// Again: her role is chosen, and the button saves a change.
			await browser.drag(kimRow, landing.x + 60, landing.y + 12, over);
			await browser.wait(`document.querySelector("[data-talk-share]")?.textContent === "Save"`);
			await browser.click('[data-talk-role="editor"]');
			await browser.click("[data-talk-share]");
			await browser.wait(`document.querySelector("[data-talk-share]") === null`);
			assert.equal(await roleIn("Landing page"), "editor");
			assert.equal(await roleIn("Deploy fix"), "out");
		});

		it("Share a chat… does it without a mouse, and a link names its chat", async () => {
			const { browser } = page;
			await hers.send(
				`look at ${page.origin}/w/${await people.pi()}/${chats["Deploy fix"]}?app=pi.coding.app please`,
			);
			await browser.wait(`${saying("[data-talk-place]", "Deploy fix")} !== undefined`);
			await browser.wait(`document.querySelector("[data-talk-share-with]") !== null`);
			await shot("15-link");
			await browser.click("[data-talk-more]");
			await browser.settled("[data-talk-share-a-chat]");
			await browser.click("[data-talk-share-a-chat]");
			await browser.wait(`document.querySelector('[data-talk-chat="${chats["Deploy fix"]}"]') !== null`);
			await shot("16-which");
			await browser.click(`[data-talk-chat="${chats["Deploy fix"]}"]`);
			await browser.wait(`document.querySelector("[data-talk-share]") !== null`);
			await browser.click('[data-talk-role="viewer"]');
			await browser.click("[data-talk-share]");
			await browser.wait(`document.querySelector("[data-talk-share]") === null`);
			assert.equal(await roleIn("Deploy fix"), "in");
			await browser.wait(`document.querySelector("[data-talk-share-with]") === null`);
		});

		it("sends a message on to an agent, as changed", async () => {
			const { browser } = page;
			await hers.send("the login breaks on Safari");
			await browser.wait(`${saying("[data-talk-message]", "breaks on Safari")} !== undefined`);
			await browser.evaluate(
				`${saying("[data-talk-message]", "breaks on Safari")}.querySelector("[data-talk-to-pi]").setAttribute("data-test-pass", "")`,
			);
			await browser.click("[data-test-pass]");
			await browser.wait(`document.querySelector("[data-talk-pass]")?.value.startsWith("Kim wrote:") === true`);
			await browser.type("[data-talk-pass]", "Fix this.");
			await shot("17-send-to-pi");
			await browser.click("[data-talk-pass-send]");
			await browser.wait(`document.querySelector("[data-talk-sent]") !== null`);
			await press("button", "Open the chat");
			await browser.wait(
				`document.querySelector("[data-coding-session]")?.innerText.includes("Fix this.") === true`,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-session]").innerText.includes("deploy up")`),
				false,
			);
		});

		it("removes a contact, and from the chats shared", async () => {
			const { browser } = page;
			await browser.click("[data-talk-more]");
			await browser.settled("[data-talk-remove]");
			await browser.click("[data-talk-remove]");
			await browser.wait(`document.querySelector("[data-talk-also]") !== null`);
			await shot("18-remove");
			await press("[data-talk-remove-sheet] button, [role=dialog] button, [role=alertdialog] button", "Remove");
			await browser.wait(`document.querySelector("[data-talk-contact]") === null`);
			assert.deepEqual([await roleIn("Landing page"), await roleIn("Deploy fix")], ["out", "out"]);
		});

		it("nothing went wrong on the page", () => {
			assert.deepEqual([page.browser.errors, page.browser.warnings], [[], []]);
		});
	});
}

for (const look of ["desktop-light", "phone-light", "phone-dark"] as const) {
	describe(`the contact's own page, and a new device of the owner's (${look})`, { skip }, () => {
		const [v1, testing] = kit!;
		const context = v1.BACKGROUND_CONTEXT;
		const phone = look.startsWith("phone");
		let page: Page;
		let people: ReturnType<typeof devicesOn>;
		const shot = async (name: string) => {
			if (SHOTS !== undefined) await page.browser.screenshot(`${SHOTS}/${look}-${name}.png`);
		};
		const opened = async (as: Parameters<typeof testing.openPage>[0]["as"]) => {
			page = await testing.openPage(
				{
					plugins: [...PLUGINS, testing.TEST_MODEL_PROVIDER],
					as,
					viewport: phone ? testing.PHONE : testing.DESKTOP,
					colorScheme: look.endsWith("dark") ? "dark" : "light",
				},
				context,
			);
			people = devicesOn(page.server);
			hurried(page, shot);
		};
		const until = async (what: string, check: () => boolean | undefined) => {
			const end = Date.now() + 15_000;
			while (check() !== true) {
				if (Date.now() > end) assert.fail(`waited for ${what}; ${people.errors.map(String).join("; ")}`);
				await new Promise((resolve) => setTimeout(resolve, 30));
			}
		};
		afterEach(async () => {
			assert.deepEqual([page.browser.errors, page.browser.warnings], [[], []]);
			await people?.close();
			await page?.close(context);
		});

		it("a contact with no chat lands in the conversation, and sees nobody else", async () => {
			await opened((server, ctx) => testing.person(server, { name: "Kim" }, ctx));
			const { browser } = page;
			const mac = await people.device(await testing.owner(page.server, context), "Chrome on Mac");
			await begin(mac.self);
			const leo = await testing.person(page.server, { name: "Leo" }, context);
			await mac.add({ person: leo.person });
			const { thing } = await mac.add({ invite: "Kim" });
			// The role the invite's page gives; the conversation is joined by opening it.
			await giveInvite(page, mac, thing);
			const his = await mac.line(thing);
			await page.open(`/w/${await people.pi()}/t/${thing}`);
			await browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
			await page.open("/?app=pi.coding.app");
			await browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
			await until("him ready", () => his.state.kind === "ready");
			await his.send("hello Kim");
			await browser.wait(
				`document.querySelector("[data-talk-message]")?.textContent.includes("hello Kim") === true`,
			);
			await browser.type('[data-talk] [role="textbox"]', "hi");
			await browser.enter();
			await until("her answer", () => his.state.messages.at(-1)?.text === "hi");
			await shot("20-contact");
			assert.equal(await browser.evaluate(`document.body.innerText.includes("Leo")`), false);
			assert.equal(await browser.evaluate(`document.querySelector("[data-talk-plus]")`), null);
			if (!phone) assert.equal(await browser.evaluate(`document.querySelectorAll("[data-talk-contact]").length`), 1);

			// The host starts over: she is told, and goes on when she says so.
			his.close();
			const fresh = await people.device(mac.who, "New Mac");
			await begin({ ...fresh.self, over: true });
			const again = await fresh.line(thing);
			await browser.wait(`document.querySelector('[data-talk-state="changed"]') !== null`);
			await shot("21-started-over");
			await browser.click("[data-talk-go-on]");
			await until("her ask", () => again.state.asking.length === 1);
			await browser.wait(
				`document.querySelector("[data-talk-number]")?.textContent === ${JSON.stringify("@@")}`.replace(
					"@@",
					again.state.asking[0]!.number,
				),
			);
			await shot("21b-asks");
			await again.allow(again.state.asking[0]!);
			await until("him ready once more", () => again.state.kind === "ready");
			await again.send("back again");
			await browser.wait(`document.querySelectorAll("[data-talk-message]").length === 3`);
		});

		it("a new browser of the owner's waits, and his code lets it in", async () => {
			await opened(testing.owner);
			const { browser } = page;
			const mac = await people.device(page.as, "Chrome on Mac");
			const code = await begin(mac.self);
			const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
			const { thing } = await mac.add({ person: kim.who.person });
			const hers = await kim.line(thing);
			const his = await mac.line(thing);
			await until("both ready", () => hers.state.kind === "ready" && his.state.kind === "ready");
			await hers.send("before this browser");
			await until("his Mac reading it", () => his.state.messages.length === 1);
			// From here on no other device of his is there to seal the keys: the code's own have to open them.
			his.close();
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(`document.querySelector('[data-talk-not-in="asks"]') !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-talk]").innerText.includes("before")`),
				false,
			);
			await shot("22-new-browser");
			await until("it asking on his Mac", () => mac.contacts.own.value?.length === 3);
			await browser.type("[data-talk-code-field]", "0000-0000-0000-0000-0000-0000-00");
			await browser.click("[data-talk-code-enter]");
			await browser.wait(
				`document.querySelector("[data-talk-not-in]").innerText.includes("not your recovery code")`,
			);
			await browser.evaluate(`(() => {
				const field = document.querySelector("[data-talk-code-field]");
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "");
				field.dispatchEvent(new Event("input", { bubbles: true }));
			})()`);
			await browser.type("[data-talk-code-field]", code.toLowerCase());
			await browser.click("[data-talk-code-enter]");
			await browser.wait(
				`document.querySelector("[data-talk-message]")?.textContent.includes("before this browser") === true`,
			);
			// It stays in: the code is not needed again.
			await browser.reload();
			await browser.wait(
				`document.querySelector("[data-talk-message]")?.textContent.includes("before this browser") === true`,
			);
			await browser.type('[data-talk] [role="textbox"]', "from here too");
			await browser.enter();
			await until("hers", () => hers.state.messages.at(-1)?.text === "from here too");
		});

		it("a new browser let in from his Mac asks him whether he did", async () => {
			await opened(testing.owner);
			const { browser } = page;
			const mac = await people.device(page.as, "Chrome on Mac");
			await begin(mac.self);
			const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
			const { thing } = await mac.add({ person: kim.who.person });
			const [hers, his] = [await kim.line(thing), await mac.line(thing)];
			await until("both ready", () => hers.state.kind === "ready" && his.state.kind === "ready");
			await hers.send("before this browser");
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(
				`document.querySelector('[data-talk-not-in="asks"] [data-talk-number]')?.textContent.length === 14`,
			);
			const number = await browser.text("[data-talk-not-in] [data-talk-number]");
			const list = hostList(page.as.person);
			await until("the ask", () => mac.contacts.own.value?.length === 3);
			const rows = mac.contacts.own.value as readonly Device[];
			const self = (await thisDevice(mac.vault, "x"))!;
			const asks = rows.find(({ id, kind }) => kind === "browser" && id !== self.id)!;
			assert.equal(await numberOf(list, asks.id, self.id), number);
			await markOwn({ ...mac.self, keys: self.keys, by: self.id, device: asks, as: "let" });
			await browser.wait(`document.querySelector('[data-talk-not-in="confirm"]') !== null`);
			await shot("25-confirm");
			assert.equal(await browser.evaluate(`document.querySelector("[data-talk-message]")`), null);
			await browser.click("[data-talk-confirm]");
			await browser.wait(
				`document.querySelector("[data-talk-message]")?.textContent.includes("before this browser") === true`,
			);
		});

		it("starting over shows a new code; closed unsaved, the sidebar says so", async () => {
			await opened(testing.owner);
			const { browser } = page;
			const mac = await people.device(page.as, "Chrome on Mac");
			await begin(mac.self);
			const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
			const { thing } = await mac.add({ person: kim.who.person });
			const [hers, his] = [await kim.line(thing), await mac.line(thing)];
			await until("both ready", () => hers.state.kind === "ready" && his.state.kind === "ready");
			his.close();
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(`document.querySelector("[data-talk-start-over]") !== null`);
			await browser.click("[data-talk-start-over]");
			await browser.wait(`document.querySelector("[data-things-confirm-popover]") !== null`);
			await browser.evaluate(
				`${saying("[data-things-confirm-popover] button", "Start over")}.setAttribute("data-test-over", "")`,
			);
			await browser.click("[data-test-over]");
			await browser.wait(`document.querySelector("[data-talk-code]") !== null`);
			await shot("23-new-code");
			await browser.escape();
			await browser.wait(`document.querySelector("[data-talk-code]") === null`);
			await until("her told", () => hers.state.kind === "changed");
			await hers.accept();
			// Hers asks here with the number she sees, though nothing can be read yet.
			await browser.wait(`document.querySelector("[data-talk-ask] [data-talk-allow]") !== null`);
			await browser.click("[data-talk-ask] [data-talk-allow]");
			await browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
			await hers.send("new start");
			await browser.wait(`${saying("[data-talk-message]", "new start")} !== undefined`);
			if (phone) return;
			await browser.wait(`document.querySelector("[data-talk-unsaved]") !== null`);
			await shot("24-unsaved");
			await press("[data-talk-unsaved] button", "Make a new one");
			await browser.wait(`document.querySelector("[data-talk-code]") !== null`);
			await browser.click("[data-talk-saved]");
			await browser.click("[data-talk-continue]");
			await browser.wait(`document.querySelector("[data-talk-unsaved]") === null`);
		});

		const press = async (selector: string, words: string) => {
			const { browser } = page;
			await browser.wait(`${saying(selector, words)} !== undefined`);
			await browser.evaluate(`${saying(selector, words)}.setAttribute("data-test-press", "")`);
			await browser.click("[data-test-press]");
		};
	});
}
