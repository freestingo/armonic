import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { MusicIcon } from "lucide-react";
import { loadSpeakers } from "~/audio/speakers";
import { Study } from "~/components/study";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { fromServer } from "~/from-server";
import { type Music, readMidi } from "~/music/midi";
import { getRecording } from "~/server/library.functions";
import { songQuery } from "~/songs/queries";

export const Route = createFileRoute("/songs/$id")({
  loader: async ({ params, context: { queryClient } }) => {
    const query = { ...songQuery(params.id), staleTime: 0 };
    const song = await fromServer(() => queryClient.fetchQuery(query));
    if (!song) {
      throw notFound();
    }
    if (song.stage !== "done") {
      return { song };
    }
    const load = () =>
      Promise.all([getMusic(song.id), getRecording({ data: song.id }), loadSpeakers()]);
    const [music, recorded] = await fromServer(load);
    return { song, music, recorded };
  },
  component: StudyPage,
});

/** The song's notes, unless Armonic can't reach the folder that they're in. */
async function getMusic(id: string): Promise<Music | undefined> {
  const answer = await fetch(`/api/songs/${id}/midi`);
  if (answer.status === 503 || answer.status === 404) {
    return undefined;
  }
  if (!answer.ok) {
    throw new Error(`The notes didn't arrive (${answer.status})`);
  }
  return readMidi(await answer.arrayBuffer());
}

function StudyPage() {
  const { song, music, recorded } = Route.useLoaderData();
  if (music && recorded) {
    return <Study key={song.id} song={song} music={music} recorded={recorded} />;
  }
  return (
    <main className="flex min-h-dvh">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MusicIcon />
          </EmptyMedia>
          <EmptyTitle>
            <h1>{song.title}</h1>
          </EmptyTitle>
          <EmptyDescription>
            {song.stage === "done"
              ? "This song can't be loaded at the moment. The folder with the audio files may be out of reach."
              : "Its notes aren't written down yet."}
          </EmptyDescription>
          <EmptyDescription>
            <Link to="/">Go to the songs</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </main>
  );
}
