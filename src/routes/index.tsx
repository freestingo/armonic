import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { usePiano } from "~/piano/use-piano";
import { type FailedUpdate, failedUpdate } from "~/server/updates";
import { appVersion } from "~/server/version";

const getStatus = createServerFn({ method: "GET" }).handler(async () => ({
  version: appVersion(),
  failedUpdate: await failedUpdate(),
}));

export const Route = createFileRoute("/")({
  loader: () => getStatus(),
  component: Home,
});

function Home() {
  const { version, failedUpdate } = Route.useLoaderData();
  const { state, retry } = usePiano();
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex items-baseline justify-between gap-6 px-6 py-5">
        <h1 className="text-xl font-semibold tracking-tight">Armonic</h1>
        <p className="truncate text-xs text-muted">
          Version <span data-testid="version">{version}</span>
        </p>
      </header>
      {failedUpdate && <FailedUpdateNotice {...failedUpdate} />}
      <div className="grid flex-1 place-content-center justify-items-center gap-4 px-6 text-center">
        {state.status === "loading" && (
          <>
            <p role="status">Getting the piano ready…</p>
            <progress aria-label="Piano sounds loaded" value={state.share} max={1} />
          </>
        )}
        {state.status === "failed" && (
          <>
            <p role="alert">
              The piano sounds couldn't be loaded. Check your connection to Armonic.
            </p>
            <button type="button" className="action" onClick={retry}>
              Try again
            </button>
          </>
        )}
        {state.status === "ready" && (
          <p className="max-w-prose text-muted">
            Click a key to hear it. The closer to its front edge, the louder it plays.
          </p>
        )}
      </div>
      <PianoKeyboard piano={state.status === "ready" ? state.piano : undefined} />
    </main>
  );
}

function FailedUpdateNotice({ version, at }: FailedUpdate) {
  return (
    <aside
      aria-label="Failed update"
      className="mx-6 rounded-lg border border-accent bg-accent/10 px-4 py-3"
    >
      The update to version {version} didn't work, so the previous version is back with its
      database.
      {/* The server may be in another time zone. */}
      <ClientOnly>
        {" That was on "}
        {new Date(at).toLocaleString("en-GB", {
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
        })}
        .
      </ClientOnly>{" "}
      The next version will be installed as usual.
    </aside>
  );
}
