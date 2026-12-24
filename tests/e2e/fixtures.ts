import { test as base, expect } from "@playwright/test";

type Fixtures = {
  /** Problems a test expects, such as the error the browser logs for a missing page. */
  expectedProblems: RegExp[];
  noHiddenProblems: undefined;
};

// Every test also fails if the page logs an error, crashes, or contacts another website.
export const test = base.extend<Fixtures>({
  baseURL: async ({ baseURL }, use) => {
    await use(process.env.E2E_BASE_URL ?? baseURL);
  },
  expectedProblems: [[], { option: true }],
  noHiddenProblems: [
    async ({ page, baseURL, expectedProblems }, use) => {
      const problems: string[] = [];
      const ownOrigin = new URL(baseURL ?? "http://unset.invalid").origin;
      page.on("pageerror", (error) => problems.push(`crash: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") {
          problems.push(`console error: ${message.text()}`);
        }
      });
      page.on("request", (request) => {
        const { origin, protocol } = new URL(request.url());
        if (protocol.startsWith("http") && origin !== ownOrigin) {
          problems.push(`contacted another website: ${request.url()}`);
        }
      });
      await use(undefined);
      const unexpected = problems.filter((p) => !expectedProblems.some((known) => known.test(p)));
      expect(unexpected, "problems in the background").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
