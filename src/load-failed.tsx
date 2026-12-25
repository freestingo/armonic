import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { OutOfReach } from "~/from-server";

/** Takes the place of a page that couldn't be loaded. */
export function LoadFailed({ error }: ErrorComponentProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function tryAgain() {
    setBusy(true);
    await router.invalidate({ sync: true });
    setBusy(false);
  }

  return (
    <main className="mx-auto grid max-w-5xl justify-items-start gap-4 px-6 py-12">
      <div role="alert" className="grid gap-2">
        <h1 className="text-2xl font-semibold">This page can't be loaded right now</h1>
        <p>
          {error instanceof OutOfReach
            ? "Armonic may be restarting, for example to install an update. That only takes a few seconds."
            : "Armonic is running, but something is wrong with it. Its log on the server says more."}
        </p>
      </div>
      <Button disabled={busy} onClick={() => void tryAgain()}>
        Try again
      </Button>
    </main>
  );
}
