// A design's name and its file's.

/** The longest name, in characters. */
const NAME_MAX = 80;

/** What some system keeps out of a file's name, or reads as a way to another folder. */
const REFUSED = /[/\\:*?"<>|\p{Cc}]|^\./u;

/** The file of a design named `name` (typed with or without `.html`); `undefined` for a name a file can't have. */
export function fileOf(name: string): string | undefined {
	const bare = nameOf(name.trim()).trim();
	return bare === "" || bare.length > NAME_MAX || REFUSED.test(bare) ? undefined : `${bare}.html`;
}

/** The name of the design in `file`. */
export function nameOf(file: string): string {
	return file.replace(/\.html$/i, "");
}

/** A new design: plain's own New board. */
export const EMPTY =
	'<div title="Board" style="position:relative;width:640px;height:480px;background-color:white"></div>';
