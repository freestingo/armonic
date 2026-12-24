// Builds the Docker image that the end-to-end tests run against.
// Its version is the commit it was built from, or APP_VERSION if that is set.
import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function versionFromGit() {
  const unsaved = git("status", "--porcelain") ? "-with-uncommitted-changes" : "";
  return git("rev-parse", "HEAD") + unsaved;
}

const version = process.env.APP_VERSION || versionFromGit();
execFileSync(
  "docker",
  ["build", "--build-arg", `APP_VERSION=${version}`, "--tag", "armonic:test", "."],
  { stdio: "inherit" },
);
console.log(`Built armonic:test, version ${version}`);
