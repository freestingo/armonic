import { createFileRoute, redirect } from "@tanstack/react-router";
import { fromServer } from "~/from-server";
import { forget, openSong } from "~/music/bookmark";
import { getSong } from "~/server/library.functions";

/**
 * What the icon on a phone's home screen opens. If the phone has closed Armonic while a song was open,
 * that's this song again, and otherwise the list.
 */
export const Route = createFileRoute("/launch")({
  loader: async () => {
    const id = openSong();
    const song = id === undefined ? undefined : await fromServer(() => getSong({ data: id }));
    if (song?.stage === "done") {
      throw redirect({ to: "/songs/$id", params: { id: song.id }, replace: true });
    }
    // It may have been deleted in the meantime.
    forget();
    throw redirect({ to: "/", replace: true });
  },
});
