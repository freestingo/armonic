import { connect, createServer, type Socket } from "node:net";
import { test as base, freePort } from "./armonic";

/** A connection between the browser and Armonic that the test can slow down and cut. */
async function startConnection(armonic: string) {
  const { hostname, port } = new URL(armonic);
  const ownPort = await freePort();
  const sockets = new Set<Socket>();
  let speed = Number.POSITIVE_INFINITY;
  let works = true;
  const relay = createServer((browser) => {
    if (!works) {
      browser.destroy();
      return;
    }
    const server = connect(Number(port), hostname);
    for (const [socket, other] of [
      [browser, server],
      [server, browser],
    ] as const) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => {
        sockets.delete(socket);
        other.destroy();
      });
    }
    server.pipe(browser);
    browser.on("data", (part) => {
      server.write(part);
      browser.pause();
      setTimeout(() => browser.resume(), (part.length / speed) * 1000);
    });
  });
  await new Promise<void>((resolve) => relay.listen(ownPort, "127.0.0.1", resolve));
  const cut = () => {
    works = false;
    for (const socket of sockets) {
      socket.destroy();
    }
  };
  return {
    url: `http://127.0.0.1:${ownPort}`,
    limitUploadsTo(bytesPerSecond: number) {
      speed = bytesPerSecond;
    },
    cut,
    restore() {
      works = true;
      speed = Number.POSITIVE_INFINITY;
    },
    close() {
      cut();
      relay.close();
    },
  };
}

type Connection = Awaited<ReturnType<typeof startConnection>>;

/** For tests in which the browser's connection to Armonic is slow or breaks. */
export const testWithConnection = base.extend<{ connection: Connection }>({
  connection: async ({ armonic }, use) => {
    const connection = await startConnection(armonic.url);
    await use(connection);
    connection.close();
  },
  baseURL: async ({ connection }, use) => use(connection.url),
});
