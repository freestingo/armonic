import { PencilIcon } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { renameSong } from "~/server/library.functions";
import { LONGEST_TITLE, type Song, tidyTitle } from "~/songs/song";

/** A button that asks for another name for a song. */
export function RenameSong({ song, onRenamed }: { song: Song; onRenamed: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(song.title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    const answer = await renameSong({ data: { id: song.id, title } }).catch(() => ({
      problem: "Armonic can't be reached at the moment.",
    }));
    setProblem(answer?.problem);
    if (!answer) {
      // If the list doesn't arrive now, it follows by itself soon.
      await onRenamed().catch(() => {});
      setOpen(false);
    }
    setBusy(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setTitle(song.title);
          setProblem(undefined);
        }
      }}
    >
      <DialogTrigger
        render={<Button variant="ghost" size="icon" aria-label={`Rename ${song.title}`} />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <form onSubmit={(event) => void save(event)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename this song</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            <Input
              aria-label="Name"
              value={title}
              onChange={({ currentTarget }) => setTitle(currentTarget.value)}
              onFocus={({ currentTarget }) => currentTarget.select()}
              maxLength={LONGEST_TITLE}
              autoComplete="off"
            />
            {problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={busy || !tidyTitle(title)}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
