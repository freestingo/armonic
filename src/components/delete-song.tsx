import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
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
import { FieldError } from "~/components/ui/field";
import { changed } from "~/from-server";
import { deleteSong } from "~/server/library.functions";
import { libraryQuery } from "~/songs/queries";
import type { Song } from "~/songs/song";

/** A button that deletes a song after a question. */
export function DeleteSong({ song }: { song: Song }) {
  const queryClient = useQueryClient();
  const deletion = useMutation({
    mutationFn: () => changed(deleteSong({ data: song.id })),
    // The question belongs to the song's row, so it goes together with it.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: libraryQuery.queryKey }),
  });
  return (
    <AlertDialog onOpenChange={() => deletion.reset()}>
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
          <FieldError>{deletion.error?.message}</FieldError>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deletion.isPending}
            onClick={() => deletion.mutate()}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
