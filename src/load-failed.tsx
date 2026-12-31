import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { CloudOffIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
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
    <main className="flex min-h-dvh">
      <Empty>
        <EmptyHeader role="alert">
          <EmptyMedia variant="icon">
            <CloudOffIcon />
          </EmptyMedia>
          <EmptyTitle>
            <h1>This page can't be loaded right now</h1>
          </EmptyTitle>
          <EmptyDescription>
            {error instanceof OutOfReach
              ? "Armonic may be restarting, for example to install an update. That only takes a few seconds."
              : "Armonic is running, but something is wrong with it. Its log on the server says more."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button disabled={busy} onClick={() => void tryAgain()}>
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
