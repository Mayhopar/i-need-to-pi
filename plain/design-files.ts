// The designs' files on a machine: the list of a folder's designs, a new one, and one design's file read, followed and
// written. Everything goes through the machine's environment, so it is the same on this device and on another machine.

import { Buffer } from "node:buffer";
import { BACKGROUND_CONTEXT, type Context, type FolderPath, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/pi-roam/v1/server";
import { applied, type Edit } from "./edit.ts";
import { messages } from "./messages.ts";
import { EMPTY, fileOf } from "./names.ts";
import { DESIGN_BYTES_MAX, DESIGNS_FOLDER, DESIGNS_MAX, type Listed } from "./own.ts";
import type { Content, Saved } from "./sync.ts";

/** `result`'s value, or its failure as the page shows it. */
function must<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw invalid("args", `plain: ${result.error.message}`);
}

/** Full path of `names` below `folder`, by the machine's rules. */
export async function pathOf(
	env: ExecutionEnv,
	folder: FolderPath,
	names: readonly string[],
	ctx: Context,
): Promise<string> {
	return must(await env.joinPath([folder, ...names], ctx));
}

/** The designs in `folder` as they are now, the last changed first: none where there is no such folder. */
export async function designsIn(env: ExecutionEnv, folder: FolderPath, ctx: Context): Promise<Listed[]> {
	const found = await env.listDir(await pathOf(env, folder, [DESIGNS_FOLDER], ctx), ctx);
	if (!found.ok && (found.error.code === "not_found" || found.error.code === "not_directory")) return [];
	return must(found)
		.filter(({ name, kind }) => kind === "file" && name.endsWith(".html") && !name.startsWith("."))
		.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? -1 : 1))
		.slice(0, DESIGNS_MAX)
		.map(({ name, mtimeMs }) => ({ file: name, modified: Math.floor(mtimeMs) }));
}

/** Makes an empty design named `name` in `folder`, and the designs' folder with the first; answers its file. */
export async function makeDesign(env: ExecutionEnv, folder: FolderPath, name: string, ctx: Context): Promise<string> {
	const file = fileOf(name);
	if (file === undefined)
		throw invalid("args", "plain: no file can have this name", { message: messages.message("badName") });
	const designs = await pathOf(env, folder, [DESIGNS_FOLDER], ctx);
	must(await env.createDir(designs, { recursive: true }, ctx));
	// By its letters alone, whatever their case: many machines keep one file for both spellings, and git both.
	const wanted = file.toLowerCase();
	if (must(await env.listDir(designs, ctx)).some((entry) => entry.name.toLowerCase() === wanted))
		throw invalid("args", `plain: there is already a ${file}`, { message: messages.message("nameTaken") });
	must(await env.writeFile(await pathOf(env, folder, [DESIGNS_FOLDER, file], ctx), EMPTY, ctx));
	return file;
}

/** One design's file, read and written one at a time, each content under a number that only rises. */
export class DesignFile {
	readonly #env: (ctx: Context) => Promise<ExecutionEnv>;
	readonly #folder: FolderPath;
	readonly #file: string;
	/** What the file held when last read or written; its text `""` where it is none. */
	#now: { readonly content: Content; readonly base: string } | undefined;
	#pieces: string[] = [];
	#length = 0;
	#turn: Promise<unknown> = Promise.resolve();

	constructor(env: (ctx: Context) => Promise<ExecutionEnv>, folder: FolderPath, file: string) {
		this.#env = env;
		this.#folder = folder;
		this.#file = file;
	}

	/** Reads the file; answers what it holds, under a new number where that changed. */
	load(ctx: Context): Promise<Content> {
		return this.#inTurn(() => this.#read(ctx));
	}

	piece(first: boolean, text: string): void {
		if (first) this.#drop();
		this.#length += text.length;
		// Each unit is a byte at least: more than the file may hold is not kept, and `save` says so.
		if (this.#length <= DESIGN_BYTES_MAX) this.#pieces.push(text);
		else this.#pieces = [];
	}

	/** Makes `edit` (its text after the pieces) of version `at` and writes it, unless someone else changed the file. */
	save(at: number, edit: Edit, ctx: Context): Promise<Saved> {
		const large = this.#length > DESIGN_BYTES_MAX;
		const text = this.#pieces.join("") + edit.text;
		this.#drop();
		return this.#inTurn(async () => {
			const now = await this.#read(ctx);
			if (now.at !== at) return { kind: "changed" };
			const base = this.#now?.base ?? "";
			if (edit.start > edit.end || edit.end > base.length)
				throw invalid("args", "plain: the change is outside the design");
			const next = applied(base, { ...edit, text });
			if (large || Buffer.byteLength(next) > DESIGN_BYTES_MAX) return { kind: "too-large" };
			const env = await this.#env(ctx);
			const path = await this.#path(env, ctx);
			if (now.kind !== "text") {
				const there = await env.fileInfo(path, ctx);
				if (there.ok && there.value.kind !== "file") throw invalid("args", `plain: ${this.#file} is no file`);
				must(await env.createDir(await pathOf(env, this.#folder, [DESIGNS_FOLDER], ctx), { recursive: true }, ctx));
			}
			// Not cut short by a page that closes meanwhile: the file is written whole.
			must(await env.writeFile(path, next, BACKGROUND_CONTEXT));
			const saved = this.#next();
			this.#now = { content: { kind: "text", at: saved, text: next }, base: next };
			return { kind: "saved", at: saved };
		});
	}

	#drop(): void {
		this.#pieces = [];
		this.#length = 0;
	}

	#path(env: ExecutionEnv, ctx: Context): Promise<string> {
		return pathOf(env, this.#folder, [DESIGNS_FOLDER, this.#file], ctx);
	}

	/** The next number: above the last, and above any an earlier life of this file gave. */
	#next(): number {
		return Math.max((this.#now?.content.at ?? 0) + 1, Date.now());
	}

	async #read(ctx: Context): Promise<Content> {
		const env = await this.#env(ctx);
		const path = await this.#path(env, ctx);
		const info = await env.fileInfo(path, ctx);
		// A link or a folder of that name is no design: neither read nor written through.
		if (info.ok ? info.value.kind !== "file" : info.error.code === "not_found" || info.error.code === "not_directory")
			return this.#hold("gone", "");
		if (must(info).size > DESIGN_BYTES_MAX) return this.#hold("too-large", "");
		const text = await env.readTextFile(path, ctx);
		return !text.ok && text.error.code === "not_found" ? this.#hold("gone", "") : this.#hold("text", must(text));
	}

	#hold(kind: Content["kind"], text: string): Content {
		const { content, base } = this.#now ?? {};
		if (content?.kind === kind && base === text) return content;
		const at = this.#next();
		const next: Content = kind === "text" ? { kind, at, text } : { kind, at };
		this.#now = { content: next, base: text };
		return next;
	}

	#inTurn<T>(run: () => Promise<T>): Promise<T> {
		const turn = this.#turn.then(run, run);
		this.#turn = turn.catch(() => {});
		return turn;
	}
}
