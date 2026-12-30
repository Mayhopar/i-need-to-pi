// Blocks that overlap stand side by side, with nothing of Pi in it. After `eventLayout.ts` of the owner's Calendar
// app: blocks that overlap, directly or through others, make a group, and each takes the first lane free in it.

export type Block = { readonly key: string; readonly from: number; readonly to: number };

/** A block's lane, from 0, and how many its group has: its width is one part of `lanes`. */
export type Lane = { readonly lane: number; readonly lanes: number };

/** The lane of each block of one day, by its key (one key per block). Ends that touch do not overlap. */
export function lanesOf(blocks: readonly Block[]): ReadonlyMap<string, Lane> {
	const result = new Map<string, Lane>();
	let group: { key: string; lane: number }[] = [];
	/** Where the last block of each lane of the group ends. */
	let ends: number[] = [];
	const close = () => {
		for (const { key, lane } of group) result.set(key, { lane, lanes: ends.length });
		group = [];
		ends = [];
	};
	for (const { key, from, to } of [...blocks].sort((a, b) => a.from - b.from || a.to - b.to)) {
		if (ends.every((end) => end <= from)) close();
		const free = ends.findIndex((end) => end <= from);
		const lane = free === -1 ? ends.length : free;
		ends[lane] = to;
		group.push({ key, lane });
	}
	close();
	return result;
}

/** The pixels kept free at a day's sides, and between two lanes. */
const INSET = 2;
const GAP = 2;

/** Where a block stands across its day, as CSS; without a lane it takes the whole width. */
export function laneStyle(lane: Lane | undefined): { readonly left: string; readonly width: string } {
	const track = `(100% - ${2 * INSET}px)`;
	if (lane === undefined || lane.lanes <= 1) return { left: `${INSET}px`, width: `calc${track}` };
	return {
		left: `calc(${INSET}px + ${lane.lane} * ${track} / ${lane.lanes})`,
		width: `calc(${track} / ${lane.lanes} - ${GAP}px)`,
	};
}
