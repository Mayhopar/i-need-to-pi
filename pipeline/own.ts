// What the plugin's facets share on the wire: a checkout's pipeline as a read answers it (facts.ts's types, as
// schemas with their bounds) and the object a session's people and agents read it from.

import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	num,
	obj,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import type * as Facts from "./facts.ts";
import { LIST_MAX, NAME_MAX, REASON_MAX, REF_MAX, TASKS_MAX } from "./facts.ts";
import { pipelinePlugin } from "./plugin.ts";

const Name = str({ max: NAME_MAX });
const Ref = str({ max: REF_MAX });
const Word = str({ max: 40 });
const Reason = union([str({ max: REASON_MAX }), nul()]);
const Time = union([num(), nul()]);

const Worker = obj({ name: union([Name, nul()]), startedAt: Time, lastActivityAt: Time, nudged: bool() });

const Task = obj({
	id: Name,
	status: Word,
	attempt: int({ min: 0 }),
	reason: Reason,
	handedIn: bool(),
	worker: union([Worker, nul()]),
});

const Run = obj({
	id: Name,
	status: Word,
	reason: Reason,
	createdAt: Time,
	changedAt: num(),
	planned: bool(),
	leaseSeconds: num(),
	quietSeconds: num(),
	branch: union([Ref, nul()]),
	planner: union([Worker, nul()]),
	summary: union([Worker, nul()]),
	tasks: arr(Task, { max: TASKS_MAX }),
	tasksCut: bool(),
});

const Worktree = obj({ name: Ref, run: Name, commit: str({ max: 64 }), branch: union([Ref, nul()]) });

const Branch = obj({ name: Ref, run: Name, ahead: int({ min: 1 }) });

/** What a read answers (facts.ts's `Status`). */
export const Status = union([
	obj({ kind: lit("none") }),
	obj({
		kind: lit("pipeline"),
		now: num(),
		roam: bool(),
		run: union([Run, nul()]),
		worktrees: arr(Worktree, { max: LIST_MAX }),
		worktreesCut: bool(),
		branches: arr(Branch, { max: LIST_MAX }),
		branchesCut: bool(),
	}),
]);
export type Status = Static<typeof Status>;

// The two say the same answer: a change of one that the other doesn't follow fails the type check here.
(status: Facts.Status): Status => status;
(status: Status): Facts.Status => status;

/**
 * The pipeline of the checkout holding a folder, for a person or an agent present in the session: read anew on the
 * machine at each call, where the caller may use it (the machine rule, as the session's Changes: Use or Read for a
 * person, Work for an agent). `at` is where the chat works, as typed: the server places it and finds its checkout.
 */
export const PipelineStatus = pipelinePlugin.remote("status", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: {},
	methods: {
		read: method(obj({ at: LocationInput }), Status),
	},
});
