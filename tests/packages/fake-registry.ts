import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

/** Serves one made-up package whose versions were "published" a given number of days ago. */
export async function startFakeRegistry(name: string, daysAgo: Record<string, number>) {
  const tarballs = new Map(
    Object.keys(daysAgo).map((version) => [version, packTarball({ name, version })]),
  );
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
          dist: {
            tarball: `http://127.0.0.1:${port}/${name}/-/${version}.tgz`,
            integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
          },
        },
      ]),
    ),
  };
}

function packTarball(manifest: { name: string; version: string }) {
  const content = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(512);
  header.write("package/package.json", 0);
  header.write("0000644\0", 100);
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${content.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148);
  const padding = Buffer.alloc((512 - (content.length % 512)) % 512);
  return gzipSync(Buffer.concat([header, content, padding, Buffer.alloc(1024)]));
}
