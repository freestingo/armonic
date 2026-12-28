import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { SettingsIcon } from "lucide-react";
import { useEffect } from "react";
import { Notice } from "~/components/notice";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { PianoStatus } from "~/components/piano-status";
import { Songs } from "~/components/songs";
import { buttonVariants } from "~/components/ui/button";
import { fromServer } from "~/from-server";
import { forget } from "~/music/bookmark";
import { usePiano } from "~/piano/use-piano";
import { getLibrary } from "~/server/library.functions";
import { type FailedUpdate, failedUpdate } from "~/server/updates";
import { appVersion } from "~/server/version";
import { usePhone } from "~/use-phone";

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
  const phone = usePhone();
  // Whoever sees the list has left the song, even if the page was closed in the meantime.
  useEffect(forget, []);
  return (
    <main className="flex h-dvh min-h-112 flex-col phone:min-h-0">
      <header className="flex items-center justify-between gap-6 px-6 py-4 phone:px-4 phone:py-1">
        <h1 className="text-xl font-semibold tracking-tight">Armonic</h1>
        <div className="flex min-w-0 items-center gap-3">
          <p className="truncate text-xs text-muted-foreground">
            Version{" "}
            <span data-testid="version">
              {version.slice(0, 7)}
              <span className="phone:hidden">{version.slice(7)}</span>
            </span>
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
        <div className="px-6 pb-4 phone:px-4">
          <FailedUpdateNotice {...failedUpdate} />
        </div>
      )}
      <Songs {...library} />
      {/* On a phone, its keys would be narrower than a finger, and its sounds need much memory. */}
      {!phone && <PianoToPlay />}
    </main>
  );
}

function PianoToPlay() {
  const piano = usePiano();
  return (
    <div className="group">
      {/* This stays away for a moment after every note, or it would flicker while someone plays. */}
      <div className="flex h-11 items-center justify-center gap-3 px-6 text-sm transition-opacity delay-1500 duration-500 group-has-[[aria-pressed=true]]:opacity-0 group-has-[[aria-pressed=true]]:delay-0 group-has-[[aria-pressed=true]]:duration-0">
        <PianoStatus {...piano} />
        {piano.state.status === "ready" && (
          <p className="truncate text-muted-foreground">
            Click a key to hear it. The closer to its front edge, the louder it plays.
          </p>
        )}
      </div>
      <PianoKeyboard piano={piano.state.status === "ready" ? piano.state.piano : undefined} />
    </div>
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
