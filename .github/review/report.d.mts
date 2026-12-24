export function buildReport(
  raw: string | undefined,
  context: { sha: string; runUrl: string },
): { state: "success" | "failure" | "error"; description: string; body: string };
