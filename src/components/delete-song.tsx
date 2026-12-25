import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { deleteSong } from "~/server/library.functions";
import type { Song } from "~/songs/song";

/** A button that deletes a song after a question. */
export function DeleteSong({ song, onDeleted }: { song: Song; onDeleted: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function confirm() {
    setBusy(true);
    const answer = await deleteSong({ data: song.id }).catch(() => ({
      problem: "Armonic can't be reached at the moment.",
    }));
    setProblem(answer?.problem);
    if (!answer) {
      await onDeleted();
    }
    setBusy(false);
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setProblem(undefined);
      }}
    >
      <AlertDialogTrigger
        render={<Button variant="ghost" size="icon" aria-label={`Delete ${song.title}`} />}
      >
        <Trash2Icon />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {song.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            The recording and everything made from it will be gone for good.
          </AlertDialogDescription>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void confirm()}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
