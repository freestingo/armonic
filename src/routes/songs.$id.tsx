import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { loadSpeakers } from "~/audio/speakers";
import { Study } from "~/components/study";
import { fromServer } from "~/from-server";
import { type Music, readMidi } from "~/music/midi";
import { getRecording, getSong } from "~/server/library.functions";

export const Route = createFileRoute("/songs/$id")({
  loader: async ({ params }) => {
    const song = await fromServer(() => getSong({ data: params.id }));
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
    <main className="mx-auto grid max-w-5xl gap-2 px-6 py-12">
      <h1 className="text-2xl font-semibold">{song.title}</h1>
      <p>
        {song.stage === "done"
          ? "This song can't be loaded at the moment. The folder with the audio files may be out of reach."
          : "Its notes aren't written down yet."}
      </p>
      <p>
        <Link to="/" className="underline underline-offset-4">
          Go to the songs
        </Link>
      </p>
    </main>
  );
}
