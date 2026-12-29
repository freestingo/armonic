import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PencilIcon } from "lucide-react";
import { useId, useState } from "react";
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
import { Field, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { changed } from "~/from-server";
import { renameSong } from "~/server/library.functions";
import { libraryQuery } from "~/songs/queries";
import { LONGEST_TITLE, type Song, tidyTitle } from "~/songs/song";

/** A button that asks for another name for a song. */
export function RenameSong({ song }: { song: Song }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(song.title);
  const queryClient = useQueryClient();
  const renaming = useMutation({
    mutationFn: () => changed(renameSong({ data: { id: song.id, title } })),
    onSuccess: async () => {
      // If the list doesn't arrive now, it follows by itself soon.
      await queryClient.invalidateQueries({ queryKey: libraryQuery.queryKey });
      setOpen(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setTitle(song.title);
          renaming.reset();
        }
      }}
    >
      <DialogTrigger
        render={<Button variant="ghost" size="icon" aria-label={`Rename ${song.title}`} />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            renaming.mutate();
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>Rename this song</DialogTitle>
          </DialogHeader>
          <Field data-invalid={renaming.isError}>
            <FieldLabel htmlFor={id} className="sr-only">
              Name
            </FieldLabel>
            <Input
              id={id}
              value={title}
              onChange={({ currentTarget }) => setTitle(currentTarget.value)}
              onFocus={({ currentTarget }) => currentTarget.select()}
              maxLength={LONGEST_TITLE}
              autoComplete="off"
              aria-invalid={renaming.isError}
            />
            <FieldError>{renaming.error?.message}</FieldError>
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={renaming.isPending || !tidyTitle(title)}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
