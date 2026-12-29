import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { fromServer } from "~/from-server";
import { chooseFolder, getSettings } from "~/server/library.functions";

export const Route = createFileRoute("/settings")({
  loader: () => fromServer(getSettings),
  component: Settings,
});

function Settings() {
  const { folder, freeSpace, lastCopy } = Route.useLoaderData();
  return (
    <main className="mx-auto grid max-w-2xl gap-8 px-6 py-4 phone:px-4 phone:pt-1">
      <header className="grid gap-4">
        <Link
          to="/"
          className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground phone:h-11 phone:pr-3"
        >
          <ArrowLeftIcon className="size-4" />
          Songs
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      </header>
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Folder for the audio files</h2>
        {folder.status === "not allowed" ? (
          <p>The installation doesn't say yet where Armonic may keep audio files.</p>
        ) : (
          <>
            <FolderInUse folder={folder} freeSpace={freeSpace} />
            <FolderForm root={folder.root} current={"path" in folder ? folder.path : undefined} />
          </>
        )}
      </section>
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Copies of the database</h2>
        <p>
          Every night, Armonic copies its list of songs to the folder with the audio files. It keeps
          the last 14 copies.
        </p>
        <p className="text-muted-foreground">
          {lastCopy ? `The last copy is from ${dayInWords(lastCopy)}.` : "There's no copy yet."}
        </p>
      </section>
    </main>
  );
}

type Folder = Exclude<Awaited<ReturnType<typeof getSettings>>["folder"], { status: "not allowed" }>;

function FolderInUse({ folder, freeSpace }: { folder: Folder; freeSpace: number | undefined }) {
  if (folder.status === "not chosen") {
    return <p>Where should Armonic keep the songs and everything it makes from them?</p>;
  }
  return (
    <p role="status">
      {folder.status === "ready" ? "Armonic keeps new songs in " : "Armonic can't reach "}
      <strong className="font-medium wrap-anywhere">{folder.path}</strong>.
      {freeSpace !== undefined && ` There are ${gigabytes(freeSpace)} left on this drive.`}
    </p>
  );
}

function FolderForm({ root, current }: { root: string; current: string | undefined }) {
  const router = useRouter();
  const start = root.endsWith("/") ? root : `${root}/`;
  const [path, setPath] = useState(current?.startsWith(start) ? current.slice(start.length) : "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    const answer = await chooseFolder({ data: path }).catch(() => ({
      problem: "Armonic can't be reached at the moment.",
    }));
    if ("problem" in answer) {
      setProblem(answer.problem);
    } else {
      await router.invalidate({ sync: true });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(event) => void save(event)} className="grid gap-2">
      <label htmlFor="folder" className="text-sm font-medium">
        Folder
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm wrap-anywhere text-muted-foreground">{start}</span>
        <Input
          id="folder"
          value={path}
          onChange={({ currentTarget }) => setPath(currentTarget.value)}
          placeholder="armonic/stems"
          autoComplete="off"
          spellCheck={false}
          aria-describedby="folder-help"
          className="min-w-48 flex-1 font-mono"
        />
        <Button type="submit" disabled={busy}>
          Use this folder
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <p id="folder-help" className="text-sm text-muted-foreground">
        If the folder doesn't exist yet, Armonic creates it. New songs go there, and the songs you
        already have stay where they are.
      </p>
    </form>
  );
}

function dayInWords(day: string): string {
  return new Date(`${day}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
}

function gigabytes(bytes: number): string {
  const amount = bytes / 1e9;
  return `${amount.toLocaleString("en", { maximumFractionDigits: amount < 10 ? 1 : 0 })} GB`;
}
