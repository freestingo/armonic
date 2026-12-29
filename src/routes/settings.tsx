import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useId, useState } from "react";
import { BackToSongs } from "~/components/back-to-songs";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "~/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "~/components/ui/input-group";
import { changed, fromServer } from "~/from-server";
import { chooseFolder, getSettings } from "~/server/library.functions";
import { usePhone } from "~/use-phone";

export const Route = createFileRoute("/settings")({
  loader: () => fromServer(getSettings),
  component: Settings,
});

function Settings() {
  const { folder, freeSpace, lastCopy } = Route.useLoaderData();
  return (
    <main className="mx-auto grid max-w-2xl gap-8 px-6 py-4 phone:px-4 phone:pt-1">
      <header className="grid justify-items-start gap-4">
        {/* The arrow is in one line with the text below it. */}
        <div className="-ml-2">
          <BackToSongs />
        </div>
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
  const id = useId();
  const router = useRouter();
  const phone = usePhone();
  const start = root.endsWith("/") ? root : `${root}/`;
  const [path, setPath] = useState(current?.startsWith(start) ? current.slice(start.length) : "");
  const choice = useMutation({
    mutationFn: () => changed(chooseFolder({ data: path })),
    onSuccess: () => router.invalidate({ sync: true }),
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        choice.mutate();
      }}
      className="grid justify-items-start gap-3"
    >
      <Field data-invalid={choice.isError}>
        <FieldLabel htmlFor={id}>Folder</FieldLabel>
        <InputGroup>
          <InputGroupAddon align={phone ? "block-start" : "inline-start"}>
            <InputGroupText className="font-mono wrap-anywhere">{start}</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            id={id}
            value={path}
            onChange={({ currentTarget }) => setPath(currentTarget.value)}
            placeholder="armonic/stems"
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${id}-help`}
            aria-invalid={choice.isError}
            className="font-mono"
          />
        </InputGroup>
        <FieldError>{choice.error?.message}</FieldError>
        <FieldDescription id={`${id}-help`}>
          If the folder doesn't exist yet, Armonic creates it. New songs go there, and the songs you
          already have stay where they are.
        </FieldDescription>
      </Field>
      <Button type="submit" disabled={choice.isPending}>
        Use this folder
      </Button>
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
