import { ClientOnly, Link } from "@tanstack/react-router";
import { HeadphonesIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AddSong } from "~/components/add-song";
import { DeleteSong } from "~/components/delete-song";
import { Downloads } from "~/components/downloads";
import { Notice } from "~/components/notice";
import { Player } from "~/components/player";
import { RenameSong } from "~/components/rename-song";
import { Button, buttonVariants } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import type { FolderState } from "~/server/audio-folder";
import { getLibrary, tryAgain } from "~/server/library.functions";
import type { Laptop } from "~/server/processing";
import { clock } from "~/songs/clock";
import type { Song } from "~/songs/song";
import { type Status, statusOf } from "~/songs/status";
import { type Upload, uploads } from "~/songs/uploads";
import { useFresh } from "~/songs/use-fresh";

type Library = { songs: Song[]; folder: FolderState; laptop: Laptop };
type Refresh = () => Promise<void>;

/** The list of songs, with everything for adding and deleting them. */
export function Songs(library: Library) {
  const { value, refresh } = useFresh(library, getLibrary);
  const { songs, folder, laptop } = value;
  const running = useSyncExternalStore(uploads.subscribe, uploads.all, uploads.all);
  useEffect(() => {
    uploads.onArrival = refresh;
  }, [refresh]);

  return (
    <section
      aria-labelledby="songs"
      className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3 px-6 phone:gap-2 phone:px-4"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="songs" className="text-lg font-semibold">
          Songs
        </h2>
        <AddSong disabled={folder.status !== "ready"} />
      </div>
      <FolderNotice folder={folder} />
      {songs.some((song) => song.stage !== "done" && !song.problem) && (
        <LaptopNotice laptop={laptop} />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {running.length > 0 && (
          <ul aria-label="Uploads" className="divide-y border-b">
            {running.map((upload) => (
              <UploadRow key={upload.id} upload={upload} />
            ))}
          </ul>
        )}
        {songs.length === 0 && running.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">
            No songs yet. Add a recording with a piano in it.
          </p>
        ) : (
          <ul aria-label="Songs" className="divide-y">
            {songs.map((song) => (
              <SongRow key={song.id} song={song} laptop={laptop} refresh={refresh} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function SongRow({ song, laptop, refresh }: { song: Song; laptop: Laptop; refresh: Refresh }) {
  const status = statusOf(song, laptop);
  const [listening, setListening] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <div className="min-w-48 flex-1 phone:portrait:basis-full">
        <p className="truncate font-medium">{song.title}</p>
        <p className="text-sm text-muted-foreground">
          {song.kind === "mix" ? "Mix" : "Solo piano"} · {clock(song.seconds)} · Added
          {song.addedBy && ` by ${song.addedBy}`}
          {/* The server may be in another time zone. */}
          <ClientOnly> on {moment(song.addedAt)}</ClientOnly>
        </p>
        <SongStatus status={status} title={song.title} />
      </div>
      {/* On a phone, the buttons have a line of their own. */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-4">
        {status.kind === "failed" && (
          <Button
            variant="outline"
            onClick={() => {
              // If Armonic can't be reached right now, the button stays.
              tryAgain({ data: song.id })
                .then(refresh)
                .catch(() => {});
            }}
          >
            Try again
          </Button>
        )}
        {status.kind === "done" && (
          <Link to="/songs/$id" params={{ id: song.id }} className={buttonVariants()}>
            Open
          </Link>
        )}
        <Button
          variant="outline"
          className="phone:w-11 phone:gap-0 phone:px-0 phone:has-data-[icon=inline-start]:pl-0"
          aria-expanded={listening}
          onClick={() => setListening((before) => !before)}
        >
          <HeadphonesIcon data-icon="inline-start" />
          <span className="phone:sr-only">Listen</span>
        </Button>
        {status.kind === "done" && <Downloads song={song} />}
        <div className="flex">
          <RenameSong song={song} onRenamed={refresh} />
          <DeleteSong song={song} onDeleted={refresh} />
        </div>
      </div>
      {listening && (
        <div className="basis-full">
          <Player song={song} />
        </div>
      )}
    </li>
  );
}

function SongStatus({ status, title }: { status: Status; title: string }) {
  switch (status.kind) {
    case "waiting":
      return <p className="text-sm text-muted-foreground">Waiting</p>;
    case "done":
      return <p className="text-sm">Done</p>;
    case "failed":
      return <p className="text-sm text-destructive">Failed: {status.problem}</p>;
    case "working":
      return (
        <div className="flex items-center gap-3 text-sm">
          <span>{status.doing}</span>
          <Progress
            value={Math.round(status.share * 100)}
            aria-label={`${status.doing} of ${title}`}
            className="max-w-48 flex-1"
          />
          {status.timeLeft && <span className="text-muted-foreground">{status.timeLeft}</span>}
        </div>
      );
  }
}

function UploadRow({ upload: { id, title, share, problem } }: { upload: Upload }) {
  const percent = Math.floor(share * 100);
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="truncate font-medium">{title}</p>
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Progress value={percent} aria-label={`Uploading ${title}`} className="flex-1" />
            <span className="w-28 text-right tabular-nums">
              {percent < 100 ? `${percent}% uploaded` : "Almost done…"}
            </span>
          </div>
        )}
      </div>
      {problem && (
        <Button variant="outline" onClick={() => uploads.tryAgain(id)}>
          Try again
        </Button>
      )}
      <Button variant="ghost" onClick={() => uploads.remove(id)}>
        {problem ? "Remove" : "Cancel"}
      </Button>
    </li>
  );
}

/** Why nothing happens with the songs that are waiting. */
function LaptopNotice({ laptop }: { laptop: Laptop }) {
  switch (laptop.status) {
    case "here":
      return null;
    case "never seen":
    case "away":
      return (
        <Notice label="Laptop">
          Waiting for the laptop. It's asleep, off or offline. The work goes on by itself when it's
          back.
        </Notice>
      );
    case "too old":
      return (
        <Notice label="Laptop">
          The laptop has an older version that doesn't fit this one. The songs wait until it has
          updated itself.
        </Notice>
      );
    case "too new":
      return (
        <Notice label="Laptop">
          The laptop already has a newer version that doesn't fit this one. The songs wait until
          Armonic has updated itself here too.
        </Notice>
      );
  }
}

/** Why no songs can be added at the moment. */
function FolderNotice({ folder }: { folder: FolderState }) {
  switch (folder.status) {
    case "ready":
      return null;
    case "not allowed":
      return (
        <Notice label="Audio files">
          Armonic doesn't know yet where it may keep audio files.{" "}
          <a
            href="https://github.com/freestingo/armonic/blob/main/docs/install.md#the-folder-for-the-audio-files"
            className="underline underline-offset-4"
          >
            The installation guide
          </a>{" "}
          explains the missing step.
        </Notice>
      );
    case "not chosen":
      return (
        <Notice label="Audio files">
          Where should Armonic keep the audio files?{" "}
          <Link to="/settings" className="underline underline-offset-4">
            Choose a folder
          </Link>{" "}
          before you add the first song.
        </Notice>
      );
    case "unreachable":
      return (
        <Notice label="Audio files">
          The folder with the audio files can't be reached: {folder.path}. You can add songs again
          when it's back.
        </Notice>
      );
  }
}

/** Such as "25 December at 10:12", with the year if it isn't this one. */
function moment(time: Date): string {
  const thisYear = time.getFullYear() === new Date().getFullYear();
  return time.toLocaleString("en-GB", {
    ...{ day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
    year: thisYear ? undefined : "numeric",
  });
}
