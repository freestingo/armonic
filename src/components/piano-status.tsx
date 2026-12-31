import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import type { usePiano } from "~/piano/use-piano";

/** Says that the piano is still loading, or that it couldn't be loaded. */
export function PianoStatus({ state, retry }: ReturnType<typeof usePiano>) {
  switch (state.status) {
    case "ready":
      return null;
    case "loading":
      return (
        <>
          <p role="status">Getting the piano ready…</p>
          <Progress
            value={Math.round(state.share * 100)}
            aria-label="Piano sounds loaded"
            className="w-40"
          />
        </>
      );
    case "failed":
      return (
        <>
          <p role="alert">The piano sounds couldn't be loaded. Check your connection to Armonic.</p>
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </>
      );
  }
}
