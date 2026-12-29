// Turns the reviewer's answer into a comment on the PR and the "AI review" status
// that the merge rules ask for. No AI is involved here, so nothing in a PR can
// talk this step into letting it through.
import { fileURLToPath } from "node:url";

const MARKER = "<!-- ai-review -->";
const OUTCOME = {
  fixed: "Fixed",
  "still there": "**Still there**",
  "not a problem": "Not a problem after all",
};
const PROOF = { tests: "Yes, by tests", owner: "Look for yourself", missing: "**No**" };

/** What the reviewer hands in. It's told to by schema.json. */
type Review = {
  summary: string;
  could_go_wrong: string;
  earlier: { problem: string; outcome: keyof typeof OUTCOME; why?: string }[];
  changes_to_checks: string[];
  criteria: { criterion: string; proof: keyof typeof PROOF; why?: string }[];
  findings: Finding[];
};
type Finding = {
  severity: "serious" | "minor";
  title: string;
  explanation: string;
  file?: string;
  line?: number;
};
type Report = { state: "success" | "failure" | "error"; description: string; body: string };

export function buildReport(
  raw: string | undefined,
  { sha, runUrl }: { sha: string; runUrl: string },
): Report {
  const footer = `\n\n<sub>Reviewed commit ${sha.slice(0, 7)}. [Log](${runUrl})</sub>`;
  const review = parse(raw);
  if (!review) {
    return {
      state: "error",
      description: "The review didn't finish",
      body: `${MARKER}\n## AI review: didn't finish\n\nThe reviewer gave no usable answer, so this PR can't be merged yet. Open the log and choose **Re-run all jobs** to try again.${footer}`,
    };
  }

  const serious = review.findings.filter((finding) => finding.severity === "serious");
  const minor = review.findings.filter((finding) => finding.severity === "minor");
  const remaining = review.earlier.filter((problem) => problem.outcome === "still there");
  const unproven = review.criteria.filter((criterion) => criterion.proof === "missing");
  const reasons = [
    serious.length > 0 && count(serious.length, "serious problem", "serious problems"),
    remaining.length > 0 &&
      count(remaining.length, "earlier problem is still there", "earlier problems are still there"),
    unproven.length > 0 &&
      count(unproven.length, "criterion isn't proven", "criteria aren't proven"),
  ].filter(Boolean);
  const blocked = reasons.length > 0;

  const sections = [
    `## AI review: ${blocked ? `${reasons.join(" and ")}, so this can't be merged` : "no serious problems"}`,
    `**What changes:** ${review.summary}`,
    `**What could go wrong:** ${review.could_go_wrong}`,
    list("### Serious problems", serious.map(describe)),
    list("### Serious problems from the last review", review.earlier.map(followUp)),
    list("### Smaller remarks", minor.map(describe)),
    table(review.criteria),
    list("### Changes to how changes are checked", review.changes_to_checks),
  ].filter(Boolean);

  return {
    state: blocked ? "failure" : "success",
    description: blocked ? reasons.join(", ") : "No serious problems",
    body: `${MARKER}\n${withoutMentions(sections.join("\n\n"))}${footer}`,
  };
}

function parse(raw: string | undefined): Review | undefined {
  // Until everything in it is checked, it only claims to be one.
  let review: Review;
  try {
    review = JSON.parse(raw ?? "");
  } catch {
    return undefined;
  }
  const text = (value: unknown) => typeof value === "string" && value.trim() !== "";
  const valid =
    text(review?.summary) &&
    text(review.could_go_wrong) &&
    Array.isArray(review.earlier) &&
    review.earlier.every((p) => text(p.problem) && Object.hasOwn(OUTCOME, p.outcome)) &&
    Array.isArray(review.changes_to_checks) &&
    review.changes_to_checks.every(text) &&
    Array.isArray(review.criteria) &&
    review.criteria.every((c) => text(c.criterion) && Object.hasOwn(PROOF, c.proof)) &&
    Array.isArray(review.findings) &&
    review.findings.every((f) => ["serious", "minor"].includes(f.severity) && text(f.title));
  return valid ? review : undefined;
}

const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`;

function describe({ title, explanation, file, line }: Finding) {
  const place = file ? ` (\`${file}${line ? `:${line}` : ""}\`)` : "";
  return `**${title}.** ${explanation}${place}`.replace(/([.!?])\.\*\*/, "$1**");
}

function followUp({ problem, outcome, why }: Review["earlier"][number]) {
  return `**${problem}.** ${OUTCOME[outcome]}. ${why ?? ""}`.replace(/([.!?])\.\*\*/, "$1**");
}

function list(heading: string, items: string[]) {
  return items.length > 0 && `${heading}\n\n${items.map((item) => `- ${item}`).join("\n")}`;
}

function table(criteria: Review["criteria"]) {
  const cell = (text: string) => text.replaceAll("|", "\\|").replace(/\s+/g, " ");
  const rows = criteria.map(
    ({ criterion, proof, why }) => `| ${cell(criterion)} | ${PROOF[proof]} | ${cell(why ?? "")} |`,
  );
  return (
    rows.length > 0 &&
    `### What proves the criteria?\n\n| Criterion | Proven | Why |\n|---|---|---|\n${rows.join("\n")}`
  );
}

// An invisible character after each @ stops GitHub from notifying whoever has that name.
const withoutMentions = (text: string) => text.replace(/@(?=\w)/g, "@\u200b");

type Comment = { id: number; html_url: string; body: string; user: { login: string } };

async function github(path: string, method = "GET", body?: object) {
  const response = await fetch(`https://api.github.com/repos/${process.env.REPO}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${process.env.GH_TOKEN}`,
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to ${method} ${path}`);
  }
  return response.json();
}

async function post() {
  const { REVIEW, SHA: sha = "", PR: pr, RUN_URL: runUrl = "" } = process.env;
  const { state, description, body } = buildReport(REVIEW, { sha, runUrl });
  const comments: Comment[] = await github(`/issues/${pr}/comments?per_page=100`);
  const previous = comments.find(
    (comment) => comment.user.login === "github-actions[bot]" && comment.body.startsWith(MARKER),
  );
  const comment: Comment = previous
    ? await github(`/issues/comments/${previous.id}`, "PATCH", { body })
    : await github(`/issues/${pr}/comments`, "POST", { body });
  await github(`/statuses/${sha}`, "POST", {
    context: "AI review",
    state,
    description,
    target_url: comment.html_url,
  });
  console.log(`${state}: ${description}\n${comment.html_url}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await post();
}
