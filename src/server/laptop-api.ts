import { join } from "node:path";
import { isResult, STAGES, type Step } from "~/songs/song";
import { armonic } from "./armonic";
import { isFromLaptop } from "./laptop-key";
import type { Sender } from "./processing";
import { sendFile } from "./send-file";

/** Why a request about a step didn't work, and the number that tells the laptop what to do. */
const NUMBERS = { step: 409, results: 412, folder: 503 };

/**
 * Everything that the laptops may ask or tell. They always start the conversation, because the
 * server can't reach them:
 *
 *   POST work                      what should I do?
 *   GET  songs/<number>/<file>     the recording, or the isolated piano
 *   POST songs/<number>/progress   how far I am
 *   PUT  songs/<number>/<file>     a result
 *   POST songs/<number>/finish     this step is done
 *   POST songs/<number>/fail       this step didn't work, and why
 *
 * Each request says in two headers which laptop it comes from: `laptop-name`, with a percent sign
 * and a number for special letters, and `laptop-card: yes` if it has a graphics card. The first
 * workers said neither, and there was only one of them.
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
  const sender = senderOf(request.headers);
  const { library, processing, folder } = start();
  const [what, id = "", name = ""] = path.split("/");
  const asked = `${request.method} ${what}`;
  if (asked === "POST work") {
    const { protocol, busy } = await request.json();
    const step = await processing.nextStep(sender, Number(protocol), busy === true);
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
    const refused = await library.saveResult(song, sender.name, name, request.body, size);
    return refused ? refuse(NUMBERS[refused.because], refused.problem) : done();
  }
  if (request.method !== "POST") {
    return refuse(404, "There's nothing here.");
  }
  const said = await request.json();
  switch (name) {
    case "progress": {
      const share = Math.min(1, Math.max(0, Number(said.share) || 0));
      const secondsLeft = Number(said.secondsLeft) || undefined;
      const goesOn = await processing.report(sender, id, { share, secondsLeft });
      return goesOn ? done() : refuse(410, NOT_WANTED);
    }
    case "finish": {
      const step = STAGES.find((stage): stage is Step => stage === said.stage && stage !== "done");
      if (!step) {
        return refuse(400, "Which step?");
      }
      const refused = await library.finishStep(id, step, sender.name);
      if (refused) {
        return refuse(NUMBERS[refused.because], refused.problem);
      }
      processing.stepEnded(sender, id);
      return done();
    }
    case "fail": {
      // It will never be done. If another laptop has the song too, that one simply goes on.
      const never = { share: 0, secondsLeft: undefined };
      if (!(await processing.report(sender, id, never))) {
        return refuse(410, NOT_WANTED);
      }
      await library.setProblem(id, String(said.reason ?? "").slice(0, 500) || "Unknown reason");
      processing.stepEnded(sender, id);
      return done();
    }
    default:
      return refuse(404, "There's nothing here.");
  }
}

const NOT_WANTED = "Nobody wants this song any more, or another laptop does it.";

const senderOf = (headers: Headers): Sender => ({
  name: decoded(headers.get("laptop-name") ?? "").trim(),
  hasCard: headers.get("laptop-card") === "yes",
});

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const refuse = (status: number, problem: string) => Response.json({ problem }, { status });
const done = () => new Response(null, { status: 204 });
