import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HeadphonesIcon } from "lucide-react";
import { useState } from "react";
import { CompactButton } from "~/components/compact-button";
import { DeleteSong } from "~/components/delete-song";
import { Downloads } from "~/components/downloads";
import { Player } from "~/components/player";
import { RenameSong } from "~/components/rename-song";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemTitle,
} from "~/components/ui/item";
import { Progress } from "~/components/ui/progress";
import { tryAgain } from "~/server/library.functions";
import type { Laptop } from "~/server/processing";
import { clock, moment } from "~/songs/clock";
import { libraryQuery } from "~/songs/queries";
import type { Song } from "~/songs/song";
import { type Status, statusOf } from "~/songs/status";

type Working = Extract<Status, { kind: "working" }>;

/** A song in the list, with everything that one can do with it. */
export function SongRow({ song, laptops }: { song: Song; laptops: Laptop[] }) {
  const status = statusOf(song, laptops);
  const [listening, setListening] = useState(false);
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48 phone:portrait:basis-full">
        <ItemTitle className="max-w-full">
          <span className="truncate">{song.title}</span>
          <StatusBadge kind={status.kind} />
        </ItemTitle>
        <ItemDescription>
          {song.kind === "mix" ? "Mix" : "Solo piano"} · {clock(song.seconds)} · Added
          {song.addedBy && ` by ${song.addedBy}`} on {moment(song.addedAt)}
        </ItemDescription>
        {status.kind === "failed" && <p className="text-destructive">{status.problem}</p>}
        {status.kind === "working" && <Working status={status} title={song.title} />}
      </ItemContent>
      {/* Upright, a phone has a line of its own for them. */}
      <ItemActions className="flex-wrap">
        {status.kind === "failed" && <TryAgain song={song} />}
        {status.kind === "done" && (
          <Link to="/songs/$id" params={{ id: song.id }} className={buttonVariants()}>
            Open
          </Link>
        )}
        <CompactButton
          icon={HeadphonesIcon}
          text="Listen"
          aria-expanded={listening}
          onClick={() => setListening((before) => !before)}
        />
        {status.kind === "done" && <Downloads song={song} />}
        <div className="flex">
          <RenameSong song={song} />
          <DeleteSong song={song} />
        </div>
      </ItemActions>
      {listening && (
        <ItemFooter>
          <Player song={song} />
        </ItemFooter>
      )}
    </Item>
  );
}

function StatusBadge({ kind }: { kind: Status["kind"] }) {
  switch (kind) {
    case "waiting":
      return <Badge variant="secondary">Waiting</Badge>;
    case "done":
      return <Badge variant="outline">Done</Badge>;
    case "failed":
      return <Badge variant="destructive">Failed</Badge>;
    case "working":
      return null; // The line below says more.
  }
}

/** What a laptop is doing with the song right now, and how long it still takes. */
function Working({ status, title }: { status: Working; title: string }) {
  const { doing, laptop, share, timeLeft } = status;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="wrap-anywhere">
        {doing}
        {laptop && ` on ${laptop}`}
      </span>
      {/* If there isn't enough room next to the laptop's name, this gets a line of its own. */}
      <div className="flex min-w-60 flex-1 items-center gap-3">
        <Progress
          value={Math.round(share * 100)}
          aria-label={`${doing} of ${title}`}
          className="max-w-48 flex-1"
        />
        {timeLeft && <span className="text-muted-foreground">{timeLeft}</span>}
      </div>
    </div>
  );
}

/** If Armonic can't be reached right now, the button simply stays. */
function TryAgain({ song }: { song: Song }) {
  const queryClient = useQueryClient();
  const attempt = useMutation({
    mutationFn: () => tryAgain({ data: song.id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: libraryQuery.queryKey }),
  });
  return (
    <Button variant="outline" disabled={attempt.isPending} onClick={() => attempt.mutate()}>
      Try again
    </Button>
  );
}
