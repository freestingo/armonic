import type { Browser } from "@playwright/test";

type Dump = {
  args?: {
    dumps?: { allocators?: Record<string, { attrs?: { [name: string]: { value: string } } }> };
  };
};
/** Where browsers keep opened sound: the piano's recordings, and the pieces on the audio thread. */
const SOUND = "partition_alloc/partitions/array_buffer";

/**
 * How many bytes all opened sound takes in the browser right now. This asks the browser itself, so
 * it doesn't depend on how Armonic keeps the sound, and nothing can be forgotten. What nobody needs
 * any more is cleaned up first. A little of it is the test's own recorder.
 */
export async function memoryOfSound(browser: Browser): Promise<number> {
  const session = await browser.newBrowserCDPSession();
  const events: Dump[] = [];
  session.on("Tracing.dataCollected", ({ value }) => events.push(...(value as Dump[])));
  const complete = new Promise((resolve) => session.once("Tracing.tracingComplete", resolve));
  await session.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: {
      includedCategories: ["disabled-by-default-memory-infra"],
      excludedCategories: ["*"],
      memoryDumpConfig: {},
    },
  });
  const { success } = await session.send("Tracing.requestMemoryDump", { deterministic: true });
  await session.send("Tracing.end");
  await complete;
  await session.detach();
  const sizes = events.flatMap(({ args }) => {
    const size = args?.dumps?.allocators?.[SOUND]?.attrs?.allocated_objects_size?.value;
    return size === undefined ? [] : [Number.parseInt(size, 16)];
  });
  if (!success || sizes.length === 0) {
    throw new Error("The browser doesn't say how much memory it uses");
  }
  return sizes.reduce((sum, size) => sum + size, 0);
}
