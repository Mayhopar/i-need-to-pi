// The test account on a session's worker: its kind, so that the worker can hold one as a `ModelProvider`.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ClaudeAccount } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, ClaudeAccount);
});
