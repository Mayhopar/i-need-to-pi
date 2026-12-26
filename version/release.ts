// Reads the bundle's changelog: which version is the newest, and what changed since the one that runs.

import type { Release } from "./own.ts";

/** How many lines of what changed a release says, and how long one may be. */
const NOTES = 3;
const NOTE_MAX = 300;

/** A version's heading, with or without a date after it. */
const HEADING = /^## \[(\d+\.\d+\.\d+)\]/;

/** Whether version `a` is newer than `b`: number by number, so 1.10.0 is newer than 1.9.0. */
export function newer(a: string, b: string): boolean {
	return a.localeCompare(b, "en", { numeric: true }) > 0;
}

/**
 * The newest version in `changelog` with the first lines of what changed since `running`, newest first; `null` where
 * none is newer, or the text is no changelog.
 */
export function releaseOf(changelog: string, running: string): Release | null {
	let newest: string | undefined;
	const notes: string[] = [];
	for (const line of changelog.split(/\r?\n/)) {
		const version = HEADING.exec(line)?.[1];
		if (version !== undefined) {
			if (!newer(version, running)) break;
			newest ??= version;
		} else if (newest === undefined) continue;
		else if (line.startsWith("- ")) notes.push(line.slice(2));
		// A line broken in the file goes on with its first half.
		else if (/^\s+\S/.test(line) && notes.length > 0) notes.push(`${notes.pop()} ${line.trim()}`);
	}
	return newest === undefined
		? null
		: { version: newest, notes: notes.slice(0, NOTES).map((note) => note.slice(0, NOTE_MAX)) };
}
