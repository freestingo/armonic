// Runs a command under the AI's own GitHub identity instead of the owner's.
//
//   node scripts/as-ai.ts git commit -m "..."
//   node scripts/as-ai.ts git push -u origin my-branch
//   node scripts/as-ai.ts gh pr create --title "..." --body-file body.md
//
// It signs in as the GitHub App with the private key kept outside the repo and
// gets a token that expires after an hour. The token is only passed to the
// command's environment. It is never printed or saved.
import { spawnSync } from "node:child_process";
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const APP_ID = "6375868";
const OWNER = "freestingo";
const REPO = "armonic";
const KEY_PATH = process.env.ARMONIC_APP_KEY ?? join(homedir(), ".armonic", "github-app.pem");

function appToken() {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: now - 60, exp: now + 540, iss: APP_ID })}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(readFileSync(KEY_PATH), "base64url");
  return `${unsigned}.${signature}`;
}

async function github(path: string, token: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(
      `GitHub answered ${response.status} to ${path}: ${(await response.json()).message}`,
    );
  }
  return response.json();
}

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/as-ai.ts <command> [arguments]");
  process.exit(2);
}

const jwt = appToken();
const [app, installation] = await Promise.all([
  github("/app", jwt),
  github(`/repos/${OWNER}/${REPO}/installation`, jwt),
]);
const { token } = await github(`/app/installations/${installation.id}/access_tokens`, jwt, {
  method: "POST",
  body: JSON.stringify({ repositories: [REPO] }),
});
const botName = `${app.slug}[bot]`;
const bot = await github(`/users/${encodeURIComponent(botName)}`, token);
const botEmail = `${bot.id}+${botName}@users.noreply.github.com`;

const result = spawnSync(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    GH_TOKEN: token,
    GIT_AUTHOR_NAME: botName,
    GIT_AUTHOR_EMAIL: botEmail,
    GIT_COMMITTER_NAME: botName,
    GIT_COMMITTER_EMAIL: botEmail,
    // The empty first helper switches off the owner's saved GitHub login.
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "credential.helper",
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "credential.helper",
    GIT_CONFIG_VALUE_1: '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f',
  },
});
if (result.error) {
  console.error(result.error.message);
}
process.exit(result.status ?? 1);
