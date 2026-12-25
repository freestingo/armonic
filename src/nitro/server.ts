import type { NitroServerEntry } from "nitro/types";

// Node stops waiting for a request after five minutes. A long song over a slow connection
// takes longer than that.
export default { node: { requestTimeout: 0 } } satisfies NitroServerEntry;
