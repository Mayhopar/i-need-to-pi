// The designs' files on a machine: the list of a folder's designs, a new one, and one design's file read, followed and
// written. Everything goes through the machine's environment, so it is the same on this device and on another machine.
//
// A file is written whole: into a hidden one beside it, which then takes its place. What this server does to one file, for
// however many panels, is done one after the other (`Turns`); an agent keeps no such order, so the file is looked at once
// more right before the new one takes its place.

import { Buffer } from "node:buffer";
import { setTimeout as pause } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT,
	type Context,
	checkValue,
	type FolderPath,
	invalid,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/pi-roam/v1/server";
import { applied, type Edit } from "./edit.ts";
import { messages } from "./messages.ts";
import { EMPTY, fileOf } from "./names.ts";
import { DESIGN_BYTES_MAX, DESIGNS_FOLDER, DESIGNS_MAX, DesignFile as DesignName, type Found } from "./own.ts";
import type { Content, Saved } from "./sync.ts";

/** How long a file must stay as it was read to be taken as written whole, and how often that is tried. */
const STILL_MS = 40;
const STILL_TRIES = 10;

/** `result`'s value, or its failure as the page shows it. */
function must<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw invalid("args", `plain: ${result.error.message}`);
}

const stampOf = ({ size, mtimeMs }: { readonly size: number; readonly mtimeMs: number }) => `${size} ${mtimeMs}`;

const isAbsent = ({ code }: FileError) => code === "not_found" || code === "not_directory";

/** Work on one thing at a time, by its key, in the order it came. */
export class Turns {
	readonly #last = new Map<string, Promise<unknown>>();

	run<T>(key: string, work: () => Promise<T>): Promise<T> {
		const turn = (this.#last.get(key) ?? Promise.resolve()).then(work, work);
		const settled = turn.then(
			() => {},
			() => {},
		);
		this.#last.set(key, settled);
		void settled.then(() => {
			if (this.#last.get(key) === settled) this.#last.delete(key);
		});
		return turn;
	}
}

/** A name as machines compare them that keep one file for its spellings: whatever its case, its accents composed or not. */
const plainly = (name: string) => name.normalize("NFC").toLowerCase();

/** Full path of `names` below `folder`, by the machine's rules. */
export async function pathOf(
	env: ExecutionEnv,
	folder: FolderPath,
	names: readonly string[],
	ctx: Context,
): Promise<string> {
	return must(await env.joinPath([folder, ...names], ctx));
}

/** Whether the designs' folder is a link: it leads out of the chat's folder, and nothing goes through it. */
async function isLinked(env: ExecutionEnv, designs: string, ctx: Context): Promise<boolean> {
	const info = await env.fileInfo(designs, ctx);
	return info.ok && info.value.kind === "symlink";
}

const linked = () =>
	invalid("args", "plain: the designs folder is a link to another folder", { message: messages.message("linked") });

/** The designs in `folder` as they are now, the last changed first: none where there is no such folder. */
export async function designsIn(env: ExecutionEnv, folder: FolderPath, ctx: Context): Promise<Found> {
	const path = await pathOf(env, folder, [DESIGNS_FOLDER], ctx);
	if (await isLinked(env, path, ctx)) return { kind: "linked" };
	const found = await env.listDir(path, ctx);
	if (!found.ok && isAbsent(found.error)) return { kind: "designs", designs: [] };
	return {
		kind: "designs",
		designs: must(found)
			.filter(({ name, kind }) => kind === "file" && checkValue(DesignName, name) === undefined)
			.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? -1 : 1))
			.slice(0, DESIGNS_MAX)
			.map(({ name, mtimeMs }) => ({ file: name, modified: Math.floor(mtimeMs) })),
	};
}

/** Makes an empty design named `name` in `folder`, and the designs' folder with the first; answers its file. */
export async function makeDesign(
	env: ExecutionEnv,
	folder: FolderPath,
	name: string,
	turns: Turns,
	ctx: Context,
): Promise<string> {
	const file = fileOf(name);
	if (file === undefined)
		throw invalid("args", "plain: no file can have this name", { message: messages.message("badName") });
	const designs = await pathOf(env, folder, [DESIGNS_FOLDER], ctx);
	return turns.run(designs, async () => {
		if (await isLinked(env, designs, ctx)) throw linked();
		must(await env.createDir(designs, { recursive: true }, ctx));
		const path = await pathOf(env, folder, [DESIGNS_FOLDER, file], ctx);
		// By the names, whatever their case (git keeps both spellings, many machines one file for them), and by the machine
		// itself, which knows best whether the new file would be one that is there.
		const wanted = plainly(file);
		const there = await env.fileInfo(path, ctx);
		if (there.ok || must(await env.listDir(designs, ctx)).some((entry) => plainly(entry.name) === wanted))
			throw invalid("args", `plain: there is already a ${file}`, { message: messages.message("nameTaken") });
		if (!isAbsent(there.error)) must(there);
		must(await env.writeFile(path, EMPTY, BACKGROUND_CONTEXT));
		return file;
	});
}

/** The pieces of one save's text, as they come. */
type Upload = { readonly upload: string; readonly pieces: string[]; count: number; length: number };

/** One design's file as one panel has it, each content under a number that only rises. */
export class DesignFile {
	readonly #env: (ctx: Context) => Promise<ExecutionEnv>;
	readonly #folder: FolderPath;
	readonly #file: string;
	readonly #turns: Turns;
	readonly #key: string;
	/** What the file held when last read or written: its text (`""` where it is none), and what tells it from another. */
	#now: { readonly content: Content; readonly base: string; readonly mark: string } | undefined;
	#staged: Upload | undefined;
	/** The file's size and time when it was last read. */
	#stamp: string | undefined;

	/** `turns`: this server's, for every file of every machine; `machine`: the one `env` is of. */
	constructor(
		env: (ctx: Context) => Promise<ExecutionEnv>,
		{ machine, folder, file }: { readonly machine: string; readonly folder: FolderPath; readonly file: string },
		turns: Turns,
	) {
		this.#env = env;
		this.#folder = folder;
		this.#file = file;
		this.#turns = turns;
		this.#key = [machine, folder, plainly(file)].join("\n");
	}

	/** Reads the file; answers what it holds, under a new number where that changed. */
	load(ctx: Context): Promise<Content> {
		return this.#turns.run(this.#key, () => this.#read(ctx));
	}

	/** As `load`, but reads the file only where its size or time says that it changed: for a look every other second. */
	glance(ctx: Context): Promise<Content> {
		return this.#turns.run(this.#key, async () => {
			const env = await this.#env(ctx);
			const info = await env.fileInfo(await this.#path(env, ctx), ctx);
			const same = info.ok && this.#now !== undefined && stampOf(info.value) === this.#stamp;
			return same ? this.#now!.content : this.#read(ctx);
		});
	}

	piece(upload: string, text: string): void {
		if (this.#staged?.upload !== upload) this.#staged = { upload, pieces: [], count: 0, length: 0 };
		const staged = this.#staged;
		staged.count += 1;
		staged.length += text.length;
		// Each unit is a byte at least: more than a file may hold is not kept, and `save` says so.
		if (staged.length <= DESIGN_BYTES_MAX) staged.pieces.push(text);
		else staged.pieces.length = 0;
	}

	/**
	 * Makes `edit` (its text after the `pieces` sent for it) of version `at` and writes it, unless someone else changed the
	 * file.
	 */
	save(
		at: number,
		edit: Edit,
		pieces: { readonly upload: string; readonly count: number } | undefined,
		ctx: Context,
	): Promise<Saved> {
		const staged = this.#staged;
		this.#staged = undefined;
		if (pieces !== undefined && (staged?.upload !== pieces.upload || staged.count !== pieces.count))
			return Promise.reject(invalid("args", "plain: a part of the change is missing"));
		const sent = pieces === undefined ? undefined : staged;
		return this.#turns.run(this.#key, async () => {
			const now = await this.#read(ctx);
			if (now.at !== at) return { kind: "changed" };
			const base = this.#now?.base ?? "";
			if (edit.start > edit.end || edit.end > base.length)
				throw invalid("args", "plain: the change is outside the design");
			if (sent !== undefined && sent.length > DESIGN_BYTES_MAX) return { kind: "too-large" };
			const next = applied(base, { ...edit, text: (sent?.pieces.join("") ?? "") + edit.text });
			if (Buffer.byteLength(next) > DESIGN_BYTES_MAX) return { kind: "too-large" };
			return this.#write(now, next, ctx);
		});
	}

	/** Puts `next` in the place of what the file holds (`now`), unless that changed until the last moment. */
	async #write(now: Content, next: string, ctx: Context): Promise<Saved> {
		const env = await this.#env(ctx);
		const designs = await pathOf(env, this.#folder, [DESIGNS_FOLDER], ctx);
		const path = await this.#path(env, ctx);
		if (now.kind !== "text") {
			if (await isLinked(env, designs, ctx)) throw linked();
			const there = await env.fileInfo(path, ctx);
			if (there.ok && there.value.kind !== "file") throw invalid("args", `plain: ${this.#file} is no file`);
			must(await env.createDir(designs, { recursive: true }, ctx));
		}
		const beside = await pathOf(env, this.#folder, [DESIGNS_FOLDER, `.${uuidv7()}.tmp`], ctx);
		// From here on nothing is cut short by a page that closes meanwhile.
		try {
			must(await env.writeFile(beside, next, BACKGROUND_CONTEXT));
			if ((await this.#read(BACKGROUND_CONTEXT)).at !== now.at) return { kind: "changed" };
			must(await env.renameFile(beside, path, BACKGROUND_CONTEXT));
		} finally {
			// Gone already where it took the file's place.
			await env.remove(beside, { force: true }, BACKGROUND_CONTEXT);
		}
		const at = this.#next();
		this.#now = { content: { kind: "text", at, text: next }, base: next, mark: next };
		return { kind: "saved", at };
	}

	#path(env: ExecutionEnv, ctx: Context): Promise<string> {
		return pathOf(env, this.#folder, [DESIGNS_FOLDER, this.#file], ctx);
	}

	/** The next number: above the last, and above any an earlier life of this file gave. */
	#next(): number {
		return Math.max((this.#now?.content.at ?? 0) + 1, Date.now());
	}

	/** What the file holds; another content than before only once it stays: a file being written is read half. */
	async #read(ctx: Context): Promise<Content> {
		const env = await this.#env(ctx);
		let seen = await this.#look(env, ctx);
		for (let tries = 0; tries < STILL_TRIES && !this.#isKnown(seen); tries++) {
			await pause(STILL_MS);
			const next = await this.#look(env, ctx);
			const still = next.kind === seen.kind && next.mark === seen.mark;
			seen = next;
			if (still) break;
		}
		if (this.#now !== undefined && this.#isKnown(seen)) return this.#now.content;
		const at = this.#next();
		const content: Content = seen.kind === "text" ? { kind: "text", at, text: seen.text } : { kind: seen.kind, at };
		this.#now = { content, base: seen.text, mark: seen.mark };
		return content;
	}

	#isKnown({ kind, mark }: { readonly kind: Content["kind"]; readonly mark: string }): boolean {
		return this.#now?.content.kind === kind && this.#now.mark === mark;
	}

	/** One look at the file: its text, or why it is no design (`mark`: what tells it from another such). */
	async #look(
		env: ExecutionEnv,
		ctx: Context,
	): Promise<{ readonly kind: Content["kind"]; readonly text: string; readonly mark: string }> {
		const gone = { kind: "gone", text: "", mark: "" } as const;
		if (await isLinked(env, await pathOf(env, this.#folder, [DESIGNS_FOLDER], ctx), ctx)) return gone;
		const path = await this.#path(env, ctx);
		const info = await env.fileInfo(path, ctx);
		// A link or a folder of that name is no design: neither read nor written through.
		if (info.ok ? info.value.kind !== "file" : isAbsent(info.error)) return gone;
		const stamp = stampOf(must(info));
		this.#stamp = stamp;
		if (must(info).size > DESIGN_BYTES_MAX) return { kind: "too-large", text: "", mark: stamp };
		const text = await env.readTextFile(path, ctx);
		if (!text.ok && isAbsent(text.error)) return gone;
		const held = must(text);
		return { kind: "text", text: held, mark: held };
	}
}
