import { LayersIcon, PianoIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { ItemContent, ItemDescription, ItemMedia, ItemTitle } from "~/components/ui/item";
import type { CheckedFile, Problem } from "~/songs/audio-file";
import type { Kind } from "~/songs/song";
import { uploads } from "~/songs/uploads";

type Chosen = { file: File; checked: CheckedFile | Problem };

const CHOICES = [
  {
    kind: "mix",
    name: "A mix",
    about: "The piano plays together with other instruments or voices",
    Icon: LayersIcon,
  },
  { kind: "solo", name: "Solo piano", about: "Nothing but a piano", Icon: PianoIcon },
] as const;

/** A button for choosing a file. Then it asks what's on the recording, and uploads it. */
export function AddSong({ disabled }: { disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen>();
  const [open, setOpen] = useState(false);

  async function look(file: File) {
    setChosen({ file, checked: await check(file) });
    setOpen(true);
  }

  function add(kind: Kind) {
    if (chosen && "title" in chosen.checked) {
      uploads.start({ file: chosen.file, title: chosen.checked.title, kind });
    }
    setOpen(false);
  }

  return (
    <>
      <Button disabled={disabled} onClick={() => input.current?.click()}>
        <PlusIcon data-icon="inline-start" />
        Add a song
      </Button>
      <Input
        ref={input}
        type="file"
        accept=".mp3,.m4a,.flac,.wav,.ogg"
        hidden
        onChange={({ currentTarget }) => {
          const [file] = currentTarget.files ?? [];
          // Otherwise, choosing the same file again would do nothing.
          currentTarget.value = "";
          if (file) {
            void look(file);
          }
        }}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          {chosen && "problem" in chosen.checked && (
            <DialogHeader>
              <DialogTitle>{chosen.file.name} can't be added</DialogTitle>
              <DialogDescription>{chosen.checked.problem}</DialogDescription>
            </DialogHeader>
          )}
          {chosen && "title" in chosen.checked && (
            <>
              <DialogHeader>
                <DialogTitle>{chosen.checked.title}</DialogTitle>
                <DialogDescription>What's on this recording?</DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                {CHOICES.map(({ kind, name, about, Icon }) => (
                  <Button
                    key={kind}
                    variant="outline"
                    className="h-auto justify-start gap-3 p-3 whitespace-normal"
                    onClick={() => add(kind)}
                  >
                    <ItemMedia variant="icon">
                      <Icon />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{name}</ItemTitle>
                      <ItemDescription>{about}</ItemDescription>
                    </ItemContent>
                  </Button>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

async function check(file: File): Promise<Chosen["checked"]> {
  try {
    // Only loaded when it's needed, because it knows a lot about audio files.
    const { checkFile } = await import("~/songs/audio-file");
    return await checkFile(file, file.name);
  } catch {
    return { problem: "The connection to Armonic broke. Try again in a moment." };
  }
}
