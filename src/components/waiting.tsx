import { useSyncExternalStore } from "react";
import { audioClock } from "~/audio/clock";
import type { Recording, Trouble } from "~/audio/recording";
import { Alert, AlertTitle } from "~/components/ui/alert";
import { Spinner } from "~/components/ui/spinner";

const REASONS: Record<Trouble, string> = {
  connection: "The connection to Armonic is broken. The music waits, and goes on when it's back.",
  folder:
    "The folder with the audio files can't be reached. The music waits, and goes on when it's back.",
  file: "The recording of this song can't be loaded.",
};
const NO_SOUND =
  "This device doesn't play any sound at the moment, maybe because of a call. The music waits, and goes on when that's over.";

const subscribeToClock = (listener: () => void) => {
  const clock = audioClock();
  clock.addEventListener("statechange", listener);
  return () => clock.removeEventListener("statechange", listener);
};

/** Says why the music doesn't go on. Mostly, that's over before anyone could read it. */
export function Waiting({ recording }: { recording: Recording }) {
  const trouble = useSyncExternalStore(recording.subscribe, recording.trouble);
  const isAwake = useSyncExternalStore(subscribeToClock, () => audioClock().state === "running");
  return (
    <Alert
      role="status"
      className="absolute inset-x-6 top-4 mx-auto w-fit animate-in shadow-lg fill-mode-backwards delay-500 fade-in"
    >
      <Spinner aria-hidden />
      <AlertTitle>
        {isAwake ? (trouble ? REASONS[trouble] : "Loading the recording…") : NO_SOUND}
      </AlertTitle>
    </Alert>
  );
}
