import { Link } from "@tanstack/react-router";
import { FolderIcon, LaptopIcon, Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import type { FolderState } from "~/server/audio-folder";
import type { Laptop } from "~/server/processing";
import type { FailedUpdate } from "~/server/updates";
import { moment } from "~/songs/clock";

type Props = { label: string; icon: ReactNode; title: string; children: ReactNode };

/** Something that people should know before they go on. It isn't so urgent that it interrupts them. */
function Notice({ label, icon, title, children }: Props) {
  return (
    <Alert role="complementary" aria-label={label}>
      {icon}
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** Why nothing happens with the songs that are waiting. */
export function LaptopNotice({ laptop }: { laptop: Laptop }) {
  const about = { label: "Laptop", icon: <LaptopIcon /> };
  switch (laptop.status) {
    case "here":
      return null;
    case "never seen":
    case "away":
      return (
        <Notice {...about} title="Waiting for the laptop">
          It's asleep, off or offline. The work goes on by itself when it's back.
        </Notice>
      );
    case "too old":
      return (
        <Notice {...about} title="The laptop has an older version that doesn't fit this one">
          The songs wait until it has updated itself.
        </Notice>
      );
    case "too new":
      return (
        <Notice {...about} title="The laptop already has a newer version that doesn't fit this one">
          The songs wait until Armonic has updated itself here too.
        </Notice>
      );
  }
}

/** Why no songs can be added at the moment. */
export function FolderNotice({ folder }: { folder: FolderState }) {
  const about = { label: "Audio files", icon: <FolderIcon /> };
  switch (folder.status) {
    case "ready":
      return null;
    case "not allowed":
      return (
        <Notice {...about} title="Armonic doesn't know yet where it may keep audio files">
          <a href="https://github.com/freestingo/armonic/blob/main/docs/install.md#the-folder-for-the-audio-files">
            The installation guide
          </a>{" "}
          explains the missing step.
        </Notice>
      );
    case "not chosen":
      return (
        <Notice {...about} title="Where should Armonic keep the audio files?">
          <Link to="/settings">Choose a folder</Link> before you add the first song.
        </Notice>
      );
    case "unreachable":
      return (
        <Notice {...about} title="The folder with the audio files can't be reached">
          It's {folder.path}. You can add songs again when it's back.
        </Notice>
      );
  }
}

/** Says that the latest version didn't work here, and that the one before it is back. */
export function FailedUpdateNotice({ version, at }: FailedUpdate) {
  return (
    <Notice
      label="Failed update"
      icon={<Undo2Icon />}
      title={`The update to version ${version} didn't work`}
    >
      The previous version is back with its database. That was on {moment(new Date(at))}. The next
      version will be installed as usual.
    </Notice>
  );
}
