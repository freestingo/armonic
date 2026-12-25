import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { SettingsIcon } from "lucide-react";
import { Notice } from "~/components/notice";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { Songs } from "~/components/songs";
import { Button, buttonVariants } from "~/components/ui/button";
import { fromServer } from "~/from-server";
import { usePiano } from "~/piano/use-piano";
import { getLibrary } from "~/server/library.functions";
import { type FailedUpdate, failedUpdate } from "~/server/updates";
import { appVersion } from "~/server/version";

const getStatus = createServerFn({ method: "GET" }).handler(async () => ({
  version: appVersion(),
  failedUpdate: await failedUpdate(),
}));

export const Route = createFileRoute("/")({
  loader: () =>
    fromServer(async () => {
      const [status, library] = await Promise.all([getStatus(), getLibrary()]);
      return { ...status, library };
    }),
  component: Home,
});

function Home() {
  const { version, failedUpdate, library } = Route.useLoaderData();
  const { state, retry } = usePiano();
  return (
    <main className="flex h-dvh min-h-112 flex-col">
      <header className="flex items-center justify-between gap-6 px-6 py-4">
        <h1 className="text-xl font-semibold tracking-tight">Armonic</h1>
        <div className="flex min-w-0 items-center gap-3">
          <p className="truncate text-xs text-muted-foreground">
            Version <span data-testid="version">{version}</span>
          </p>
          <Link
            to="/settings"
            aria-label="Settings"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <SettingsIcon />
          </Link>
        </div>
      </header>
      {failedUpdate && (
        <div className="px-6 pb-4">
          <FailedUpdateNotice {...failedUpdate} />
        </div>
      )}
      <Songs {...library} />
      <PianoKeyboard piano={state.status === "ready" ? state.piano : undefined}>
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
            <Button variant="outline" size="sm" onClick={retry}>
              Try again
            </Button>
          </>
        )}
        {state.status === "ready" && (
          <p className="truncate text-muted-foreground">
            Click a key to hear it. The closer to its front edge, the louder it plays.
          </p>
        )}
      </PianoKeyboard>
    </main>
  );
}

function FailedUpdateNotice({ version, at }: FailedUpdate) {
  return (
    <Notice label="Failed update">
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
    </Notice>
  );
}
