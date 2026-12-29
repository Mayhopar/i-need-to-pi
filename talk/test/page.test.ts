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
import { deviceId, newKeys, sealOf } from "../crypto.ts";
import type { Line } from "../line.ts";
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

/** Presses the element of `selector` that says `words`. */
async function pressOn(page: Page, selector: string, words: string): Promise<void> {
	await page.browser.wait(`${saying(selector, words)} !== undefined`);
	await page.browser.evaluate(
		`document.querySelectorAll("[data-test-press]").forEach((e) => e.removeAttribute("data-test-press"))`,
	);
	await page.browser.evaluate(`${saying(selector, words)}.setAttribute("data-test-press", "")`);
	await page.browser.settled("[data-test-press]");
	await page.browser.click("[data-test-press]");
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
		const press = (selector: string, words: string) => pressOn(page, selector, words);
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

		it("adds a contact at once, by a link", async () => {
			const { browser } = page;
			await browser.wait(`document.querySelector("[data-talk-add]") !== null`);
			await shot("1-no-contact");
			await browser.click("[data-talk-add]");
			await browser.wait(`document.querySelector("[data-talk-name]") !== null`);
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

		it("a new device is said in the conversation", async () => {
			const { browser } = page;
			// The first of each is not.
			assert.equal(await browser.evaluate(`document.querySelector("[data-talk-new-device]")`), null);
			const phone = await people.device(kim.who, "Safari on iPhone", "radius");
			await browser.wait(
				`${saying("[data-talk-new-device]", "Kim is on a new device: Safari on iPhone")} !== undefined`,
			);
			const line = await phone.line(thing);
			await until(
				"the phone reading it all",
				() => line.state.messages.length > 3 && line.state.messages.every(({ kind }) => kind === "read"),
			);
			await people.device(page.as, "Chrome on Windows", "radius");
			await browser.wait(
				`${saying("[data-talk-new-device]", "You are on a new device: Chrome on Windows")} !== undefined`,
			);
			await line.send("from the phone");
			await browser.wait(`${saying("[data-talk-message]", "from the phone")} !== undefined`);
			// In its time: before what was said after it.
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-talk-new-device]").compareDocumentPosition(${saying("[data-talk-message]", "from the phone")}) & 4`,
				),
				4,
			);
			await shot("11-new-device");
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
		const [v1, testing, , , , stores] = kit!;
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
			assert.equal(await browser.evaluate(`document.querySelector("[data-talk-add]")`), null);
			if (!phone) assert.equal(await browser.evaluate(`document.querySelectorAll("[data-talk-contact]").length`), 1);
		});

		// A phone's sidebar is behind its menu.
		if (!phone)
			it("a browser that signs in anew adds a contact, with none left", async () => {
				await opened(testing.owner);
				const { browser } = page;
				const adds = async (name: string) => {
					await browser.wait(`document.querySelector("[data-talk-add]") !== null`);
					await browser.click("[data-talk-add]");
					await browser.wait(`document.querySelector("[data-talk-name]") !== null`);
					await browser.type("[data-talk-name]", name);
					await browser.click("[data-talk-invite]");
					await browser.wait(`document.querySelector("[data-talk-link]") !== null`);
					await browser.click("[data-talk-done]");
					await browser.wait(`${saying("[data-talk-contact]", name)} !== undefined`);
				};
				const mac = await people.device(page.as, "Chrome on Mac");
				/** The contact goes, and the browser's sign-in with it. */
				const leaves = async (signIn: string) => {
					await until("the contact", () => mac.contacts.rows.value?.length === 1);
					await mac.contacts.remove({ thing: mac.contacts.rows.value![0]!.thing, chats: [] }, mac.ctx);
					await until("no contact", () => mac.contacts.rows.value?.length === 0);
					await signsOut(signIn);
				};
				const first = await signsIn("radius", "/?app=pi.coding.app");
				await adds("Kim");
				await leaves(first);
				await signsIn("radius", "/?app=pi.coding.app");
				await adds("Leo");
				await until("it the same device, counting", () => {
					const own = mac.contacts.own.value ?? [];
					return own.length === 2 && own.every(({ counts }) => counts);
				});
			});

		/** Opens the conversation signed in anew by `provider`. */
		const signsIn = async (provider: string, path: string) => {
			const { token, signIn } = await people.signsIn(page.as, provider);
			await page.browser.evaluate(`localStorage.setItem("pi.sign-in", ${JSON.stringify(token)})`);
			await page.open(path);
			return signIn;
		};
		const signsOut = async (signIn: string) => {
			await people.endsSignIn(page.as, signIn);
			// Pi's page then loads itself again, signed out: a new address before that is lost to it.
			await page.browser.wait(`document.documentElement.hasAttribute("data-pi-roam-signed-out")`);
		};

		if (look === "desktop-light") {
			it("a message that can't be read yet stays unread", async () => {
				await opened(testing.owner);
				const { browser } = page;
				const mac = await people.device(page.as, "Mac", "radius");
				const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
				const { thing } = await mac.add({ person: kim.who.person });
				const hers = await kim.line(thing);
				await until("her side ready", () => hers.state.kind === "ready");
				const row = () => mac.contacts.rows.value?.[0];
				await hers.send("the server is down");
				hers.close();
				const address = `/w/${await people.pi()}/t/${thing}?app=pi.coding.app`;
				await signsIn("radius", address);
				await browser.wait(`document.querySelector('[data-talk-message="locked"]') !== null`);
				// What comes after it can be read, and is shown.
				const again = await people.device(kim.who, "Phone", "radius");
				const line = await again.line(thing);
				await until("her phone ready", () => line.state.kind === "ready");
				await line.send("call me");
				await browser.wait(`${saying("[data-talk-message]", "call me")} !== undefined`);
				await new Promise((resolve) => setTimeout(resolve, 700));
				assert.deepEqual([row()?.unread, row()?.seen], [true, 0]);
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-unread]") !== null`), true);
				// Opened anew with more after it than one page of messages.
				for (let at = 1; at <= 55; at++) await line.send(`and ${at}`);
				await page.open(address);
				await browser.wait(`${saying("[data-talk-message]", "and 55")} !== undefined`);
				await new Promise((resolve) => setTimeout(resolve, 1000));
				assert.deepEqual([row()?.unread, row()?.seen], [true, 0]);
				// The key comes: read, and seen.
				await kim.line(thing);
				await browser.wait(`${saying("[data-talk-message]", "the server is down")} !== undefined`);
				await until("it seen", () => row()?.unread === false && row()?.seen === 57);
			});

			it("a message still on its way is said so after coming back, and one deleted is never sent", async () => {
				await opened(testing.owner);
				const { browser } = page;
				await signsIn("radius", "/?app=pi.coding.app");
				const mac = await people.device(page.as, "Mac", "radius");
				const talks: ThingId[] = [];
				const lines: Line[] = [];
				for (const name of ["Kim", "Leo"]) {
					const their = await people.device(await testing.person(page.server, { name }, context), "Laptop");
					const { thing } = await mac.add({ person: their.who.person });
					talks.push(thing);
					lines.push(await their.line(thing));
				}
				const hers = lines[0]!;
				const go = async (at: number) => {
					const link = `document.querySelector('[data-talk-contact="${talks[at]}"] a')`;
					await browser.wait(`${link} !== null`);
					await browser.evaluate(`${link}.click()`);
					await browser.wait(
						`document.querySelector('[data-talk="ready"] h2')?.textContent === ${JSON.stringify(["Kim", "Leo"][at])}`,
					);
				};
				const sending = `document.querySelector("[data-talk-sending]")`;
				/** Sends a picture that waits before it goes up, until the page's `gate` is let go. */
				const sends = async (text: string) => {
					await browser.evaluate(`(async () => {
						const real = window.realEncrypt ??= crypto.subtle.encrypt.bind(crypto.subtle);
						const held = new Promise((go, fail) => { window.gate = { go, fail }; });
						held.catch(() => {});
						crypto.subtle.encrypt = async (...args) => { await held; return real(...args); };
						const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 40 });
						const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
						const data = new DataTransfer();
						data.items.add(new File([blob], "x.png", { type: "image/png" }));
						document.querySelector("[data-talk-messages]")
							.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
					})()`);
					await browser.wait(`document.querySelector("[data-talk-draft] img") !== null`);
					await browser.type('[data-talk] [role="textbox"]', text);
					await browser.enter();
					await browser.wait(`${sending} !== null`);
				};
				await go(0);
				await sends("on its way");
				await go(1);
				await go(0);
				await browser.wait(`${sending} !== null`);
				assert.match((await browser.evaluate(`${sending}.textContent`)) as string, /Sending the picture…/);
				await browser.evaluate("window.gate.go()");
				await browser.wait(`${sending} === null`);
				await until("it with her", () => hers.state.messages.length === 1);

				// Let go while another conversation is open: it is there as one comes back, once.
				await sends("while away");
				await go(1);
				await browser.evaluate("window.gate.go()");
				await until("it with her too", () => hers.state.messages.length === 2);
				await go(0);
				await browser.wait(`document.querySelectorAll("[data-talk-message]").length === 2`);
				await browser.wait(`${sending} === null`);

				await sends("I regret this");
				await go(1);
				await go(0);
				await browser.wait(`${sending} !== null`);
				assert.match((await browser.evaluate(`${sending}.textContent`)) as string, /Sending the picture…/);
				await browser.evaluate(`window.gate.fail(new Error("no"))`);
				await browser.wait(`${sending}?.textContent.includes("Not sent.") === true`);
				await browser.evaluate("crypto.subtle.encrypt = window.realEncrypt");
				await go(1);
				await go(0);
				await pressOn(page, "[data-talk-sending] button", "Delete");
				await browser.wait(`${sending} === null`);
				await browser.type('[data-talk] [role="textbox"]', "after it");
				await browser.enter();
				await until("what came after", () => hers.state.messages.at(-1)?.text === "after it");
				assert.deepEqual(
					hers.state.messages.map(({ text }) => text),
					["on its way", "while away", "after it"],
				);
			});

			it("the browser over the limit is told so", async () => {
				await opened(testing.owner);
				const { browser } = page;
				const mac = await people.device(page.as, "Mac", "radius");
				const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
				const { thing } = await mac.add({ person: kim.who.person });
				const address = `/w/${await people.pi()}/t/${thing}?app=pi.coding.app`;
				const signIn = await signsIn("radius", address);
				await browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
				await signsOut(signIn);
				// With the Mac fifty others, of which one is let go again.
				const others = await Promise.all(
					Array.from({ length: 49 }, async (_each, at) => ({
						...(await people.signsIn(page.as, "radius")),
						seal: await sealOf(await newKeys()),
						name: `Browser ${at}`,
					})),
				);
				await page.server.host.root(async (ctx) => {
					const store = await ctx.get(stores.TalkStore, {});
					const signIns = [mac.signIn!, ...others.map((each) => each.signIn)];
					for (const { signIn: its, seal, name } of others) {
						const caller = { person: page.as.person, signIn: its, signIns };
						const as = { provider: "radius", isProven: true, adds: false };
						await store.enter({ caller, id: await deviceId(seal), seal, name, ...as }, ctx);
					}
				}, context);
				const told = `document.querySelector("[data-talk-state]")?.innerText`;
				const words =
					"You use Talk on 50 browsers. End a sign-in you no longer need under Your settings → Sign-ins and security.";
				// This one was there before; one that never was is told the same.
				await signsIn("radius", address);
				await browser.wait(`${told}?.includes(${JSON.stringify(words)}) === true`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-waits]")`), null);
				await assert.rejects(people.device(page.as, "New", "radius"), /too many devices/);
				// One by a link waits as ever, and can't be allowed.
				const linked = await people.device(page.as, "Linked", "owner");
				await assert.rejects(mac.contacts.allow({ device: linked.id }, mac.ctx), /too many devices/);
				await people.endsSignIn(page.as, others[0]!.signIn);
				await page.open(address);
				await browser.wait(`document.querySelector('[data-talk="ready"]') !== null`);
			});

			it("the first contact is added at once on a browser opened by a link", async () => {
				await opened(testing.owner);
				const { browser } = page;
				await signsIn("owner", "/?app=pi.coding.app");
				await browser.wait(`document.querySelector("[data-talk-add]") !== null`);
				await browser.click("[data-talk-add]");
				await browser.wait(`document.querySelector("[data-talk-name]") !== null`);
				await browser.type("[data-talk-name]", "Kim");
				await browser.click("[data-talk-invite]");
				await browser.wait(`document.querySelector("[data-talk-link]") !== null`);
				await browser.click("[data-talk-done]");
				await browser.wait(`${saying("[data-talk-contact]", "Kim")} !== undefined`);
				await browser.evaluate(`document.querySelector("[data-talk-contact] a").click()`);
				await browser.wait(`document.querySelector('[data-talk-state="invited"]') !== null`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-waits]")`), null);
			});
		}

		it("a browser by a link with no other device of his left says so, and comes in by a press", async () => {
			await opened(testing.owner);
			const { browser } = page;
			const mac = await people.device(page.as, "Chrome on Mac", "radius");
			const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
			const { thing } = await mac.add({ person: kim.who.person });
			const hers = await kim.line(thing);
			await until("her side ready", () => hers.state.kind === "ready");
			await hers.send("still here");
			const { token } = await people.signsIn(page.as, "owner");
			await browser.evaluate(`localStorage.setItem("pi.sign-in", ${JSON.stringify(token)})`);
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(`document.querySelector("[data-talk-waits]") !== null`);
			await people.endsSignIn(page.as, mac.signIn!);
			await browser.wait(`document.querySelector('[data-talk-waits="alone"]') !== null`);
			// Also after a reload.
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(`document.querySelector('[data-talk-waits="alone"]') !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-talk-waits] :not(:has(*))").textContent`),
				"This browser was opened with a link, not with your account. Any program on the Pi's machine can make one. None of your other devices is signed in, so nobody can allow it but you, here.",
			);
			assert.equal(await browser.text("[data-talk-use]"), "Use this browser");
			assert.equal(await browser.evaluate(`document.body.innerText.includes("still here")`), false);
			await shot("25-alone");
			await browser.click("[data-talk-use]");
			await browser.wait(`${saying("[data-talk-message]", "still here")} !== undefined`);
		});

		it("a browser opened by a link from the machine says so, asks, and is let in from the sidebar", async () => {
			await opened(testing.owner);
			const { browser } = page;
			const mac = await people.device(page.as, "Chrome on Mac");
			const kim = await people.device(await testing.person(page.server, { name: "Kim" }, context), "Laptop");
			const { thing } = await mac.add({ person: kim.who.person });
			const [hers, his] = [await kim.line(thing), await mac.line(thing)];
			await until("both ready", () => hers.state.kind === "ready" && his.state.kind === "ready");
			await hers.send("before this browser");
			const { token } = await people.signsIn(page.as, "owner");
			await browser.evaluate(`localStorage.setItem("pi.sign-in", ${JSON.stringify(token)})`);
			await page.open(`/w/${await people.pi()}/t/${thing}?app=pi.coding.app`);
			await browser.wait(
				`document.querySelector("[data-talk-waits]")?.innerText.includes("This browser was opened with a link, not with your account. Any program on the Pi's machine can make one, so it doesn't get your messages by itself. Sign in with Radius here, or allow it on a device you already use.") === true`,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-talk]").innerText.includes("before this browser")`),
				false,
			);
			await shot("22-by-a-link");
			if (!phone) {
				// The same in place of Add contact.
				await browser.click("[data-talk-add]");
				await browser.wait(`document.querySelectorAll("[data-talk-waits]").length === 2`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-talk-name]")`), null);
				await browser.escape();
				await browser.wait(`document.querySelectorAll("[data-talk-waits]").length === 1`);
			}
			await browser.click("[data-talk-ask]");
			await browser.wait(
				`document.querySelector('[data-talk-waits="asked"]')?.innerText.includes("Asked.") === true`,
			);
			await shot("23-asked");
			const asks = () => mac.contacts.own.value?.find(({ asked }) => asked > 0);
			await until("the ask", () => asks() !== undefined);
			await mac.contacts.allow({ device: asks()!.id }, mac.ctx);
			await browser.wait(`${saying("[data-talk-message]", "before this browser")} !== undefined`);
			await browser.type('[data-talk] [role="textbox"]', "from here too");
			await browser.enter();
			await until("hers", () => hers.state.messages.at(-1)?.text === "from here too");
			if (phone) return;

			// Now it counts, and is asked itself.
			const other = await people.device(page.as, "Safari on Mac", "owner");
			const line = await other.line(thing);
			await until("it waiting", () => line.state.kind === "waits");
			const asked = `document.querySelector("[data-talk-own-ask]")`;
			await other.contacts.ask({ device: other.id }, other.ctx);
			await browser.wait(
				`${asked}?.innerText.includes("Safari on Mac was opened with a link and wants to read your messages.") === true`,
			);
			await shot("24-ask");
			await browser.click("[data-talk-own-ask] [data-talk-refuse]");
			await browser.wait(`${asked} === null`);
			assert.equal(line.state.kind, "waits");
			await other.contacts.ask({ device: other.id }, other.ctx);
			await browser.wait(`${asked} !== null`);
			await browser.click("[data-talk-own-ask] [data-talk-allow]");
			await until("it reading", () => line.state.messages[0]?.text === "before this browser");
			await browser.wait(`${asked} === null`);
		});
	});
}
