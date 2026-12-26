import { join } from "node:path";
import { isResult, STAGES, type Step } from "~/songs/song";
import { armonic } from "./armonic";
import { isFromLaptop } from "./laptop-key";
import { sendFile } from "./send-file";

/**
 * Everything that the laptop may ask or tell. It always starts the conversation, because the
 * server can't reach it:
 *
 *   POST work                      what should I do?
 *   GET  songs/<number>/<file>     the recording, or the isolated piano
 *   POST songs/<number>/progress   how far I am
 *   PUT  songs/<number>/<file>     a result
 *   POST songs/<number>/finish     this step is done
 *   POST songs/<number>/fail       this step didn't work, and why
 *
 * The answer 503 means that it should try the same again later. After 409 and 410 it should ask
 * for other work. After any other refusal, the song has failed.
 */
export async function answerLaptop(
  request: Request,
  path: string,
  start: () => Pick<ReturnType<typeof armonic>, "library" | "processing" | "folder"> = armonic,
): Promise<Response> {
  if (!isFromLaptop(request.headers, process.env.LAPTOP_KEY)) {
    return refuse(401, "Only the laptop may do this, with its key.");
  }
  const { library, processing, folder } = start();
  const [what, id = "", name = ""] = path.split("/");
  const asked = `${request.method} ${what}`;
  if (asked === "POST work") {
    const { protocol } = await request.json();
    const step = await processing.nextStep(Number(protocol));
    return step ? Response.json(step) : new Response(null, { status: 204 });
  }

  const song = what === "songs" ? await library.find(id) : undefined;
  if (!song) {
    return refuse(410, "This song doesn't exist any more.");
  }
  const needsFolder = request.method !== "POST" || name === "finish";
  if (needsFolder && !(await folder.isReachable(song.folder))) {
    return refuse(503, `${song.folder} can't be reached at the moment.`);
  }
  if (request.method === "GET" && (isResult(name) || name === `original.${song.format}`)) {
    return sendFile(join(song.place, name), request, { type: "application/octet-stream" }).catch(
      () => refuse(404, "This file is missing."),
    );
  }
  if (request.method === "PUT" && isResult(name) && request.body) {
    const size = Number(request.headers.get("content-length"));
    if (!size) {
      return refuse(411, "How large is the file?");
    }
    const refused = await library.saveResult(song.place, name, request.body, size);
    return refused ? refuse(503, refused.problem) : done();
  }
  if (request.method !== "POST") {
    return refuse(404, "There's nothing here.");
  }
  const said = await request.json();
  switch (name) {
    case "progress": {
      const share = Math.min(1, Math.max(0, Number(said.share) || 0));
      const secondsLeft = Number(said.secondsLeft) || undefined;
      const wanted = await processing.report(id, { share, secondsLeft });
      return wanted ? done() : refuse(410, "Nobody wants this song any more.");
    }
    case "finish": {
      const step = STAGES.find((stage): stage is Step => stage === said.stage && stage !== "done");
      if (!step) {
        return refuse(400, "Which step?");
      }
      const refused = await library.finishStep(id, step);
      processing.stepEnded();
      return refused ? refuse(refused.because === "step" ? 409 : 412, refused.problem) : done();
    }
    case "fail":
      await library.setProblem(id, String(said.reason ?? "").slice(0, 500) || "Unknown reason");
      processing.stepEnded();
      return done();
    default:
      return refuse(404, "There's nothing here.");
  }
}

const refuse = (status: number, problem: string) => Response.json({ problem }, { status });
const done = () => new Response(null, { status: 204 });
