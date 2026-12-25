import { KINDS } from "~/songs/song";
import { armonic } from "./armonic";
import { visitorName } from "./visitor";

/** Takes a file in the body of a request. Its name and its kind are in the address. */
export async function addSong(request: Request): Promise<Response> {
  const about = new URL(request.url).searchParams;
  const name = about.get("name");
  const kind = KINDS.find((known) => known === about.get("kind"));
  const size = Number(request.headers.get("content-length"));
  if (!name || !kind || !request.body || !size) {
    return Response.json({ problem: "There's no song in this request." }, { status: 400 });
  }
  const added = await armonic().library.add({
    ...{ name, kind, size, data: request.body },
    addedBy: visitorName(request.headers),
  });
  if ("problem" in added) {
    const status = added.because === "file" ? 415 : 503;
    return Response.json({ problem: added.problem }, { status });
  }
  return Response.json(added, { status: 201 });
}
