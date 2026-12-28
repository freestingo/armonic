/** Only the core of signalsmith-stretch. See stretch-core.ts in the main folder. */
declare module "virtual:stretch-core" {
  const createCore: () => Promise<import("~/audio/stretcher").Core>;
  export default createCore;
}
