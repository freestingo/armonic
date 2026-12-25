/** Nobody answers in Armonic's place, or only Tailscale does. Mostly, Armonic is just restarting. */
export class OutOfReach extends Error {}

/** Tailscale answers with 502 while Armonic is gone. Other servers in between use the others. */
const GONE = [502, 503, 504];

/**
 * Loads something that a page needs. The error of a failed request doesn't say whether Armonic is
 * out of reach or has a problem, so this asks once more, in a way that always gets a clear answer.
 */
export async function fromServer<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch {
    const answer = await fetch("/api/health").catch(() => undefined);
    if (!answer || GONE.includes(answer.status)) {
      throw new OutOfReach("Armonic doesn't answer");
    }
    // It was back just in time. If there's a real problem, it shows up again.
    return load();
  }
}
