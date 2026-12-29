// Builds the Docker images that the end-to-end tests run against:
//
//   node scripts/build-image.ts           the app, as armonic:test
//   node scripts/build-image.ts worker    the worker for the laptop, as armonic-worker:test
//
// Their version is the commit they were built from, or APP_VERSION if that is set.
import { execFileSync } from "node:child_process";

const IMAGES: Record<string, [name: string, folder: string]> = {
  app: ["armonic:test", "."],
  worker: ["armonic-worker:test", "worker"],
};

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

function versionFromGit() {
  const unsaved = git("status", "--porcelain") ? "-with-uncommitted-changes" : "";
  return git("rev-parse", "HEAD") + unsaved;
}

const [wanted = "app"] = process.argv.slice(2);
const image = IMAGES[wanted];
if (!image) {
  throw new Error(`There's no image called ${wanted}`);
}
const [name, folder] = image;
const version = process.env.APP_VERSION || versionFromGit();
execFileSync("docker", ["build", "--build-arg", `APP_VERSION=${version}`, "--tag", name, folder], {
  stdio: "inherit",
});
console.log(`Built ${name}, version ${version}`);
