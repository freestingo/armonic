import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const COMMAND = "say-version.js";

/**
 * Serves one made-up package whose versions were "published" a given number of days ago. It has a
 * command that says which version it is.
 */
export async function startFakeRegistry(name: string, daysAgo: Record<string, number>) {
  const packing = Object.keys(daysAgo).map(async (version) => {
    return [version, await pack({ name, version, bin: COMMAND })] as const;
  });
  const tarballs = new Map(await Promise.all(packing));
  const server = createServer((request, response) => {
    const { port } = server.address() as AddressInfo;
    const tarball = [...tarballs].find(([version]) => request.url === `/${name}/-/${version}.tgz`);
    if (tarball) {
      response.end(tarball[1]);
    } else if (request.url === `/${name}`) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(describePackage(name, daysAgo, tarballs, port)));
    } else {
      response.statusCode = 404;
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

function describePackage(
  name: string,
  daysAgo: Record<string, number>,
  tarballs: Map<string, Buffer>,
  port: number,
) {
  const versions = Object.keys(daysAgo);
  const date = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  return {
    name,
    "dist-tags": { latest: versions.at(-1) },
    time: Object.fromEntries(versions.map((version) => [version, date(daysAgo[version] ?? 0)])),
    versions: Object.fromEntries(
      [...tarballs].map(([version, tarball]) => [
        version,
        {
          name,
          version,
          bin: { [name]: COMMAND },
          dist: {
            tarball: `http://127.0.0.1:${port}/${name}/-/${version}.tgz`,
            integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
          },
        },
      ]),
    ),
  };
}

/** Packs it like `npm publish` does. */
async function pack(manifest: { name: string; version: string; bin: string }): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), "armonic-package-"));
  const path = (file: string) => join(folder, "package", file);
  await mkdir(path(""));
  await writeFile(path("package.json"), JSON.stringify(manifest));
  const program = `#!/usr/bin/env node\nconsole.log("This is ${manifest.version}");\n`;
  await writeFile(path(COMMAND), program, { mode: 0o755 });
  const options = { cwd: folder, encoding: "buffer" } as const;
  const { stdout } = await promisify(execFile)("tar", ["-czf", "-", "package"], options);
  await rm(folder, { recursive: true });
  return stdout;
}
