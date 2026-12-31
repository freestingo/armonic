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

/** Why a laptop can't work, to go on after its name. */
const REASONS: Record<Exclude<Laptop["status"], "here">, string> = {
  away: "is asleep, off or offline.",
  busy: "is busy: another program needs its graphics card.",
  "too old": "has an older version that doesn't fit this one, and has to update itself first.",
  "too new":
    "already has a newer version that doesn't fit this one. Armonic has to update itself here first.",
};

/** Why nothing happens with the songs that are waiting. If one laptop can work, that's enough. */
export function LaptopNotice({ laptops }: { laptops: Laptop[] }) {
  // One that has never been in touch is asleep, off or offline too.
  const all: Laptop[] = laptops.length > 0 ? laptops : [{ name: "", status: "away" }];
  const reasons = all.map(({ name, status }) => ({
    name,
    reason: status !== "here" && REASONS[status],
  }));
  if (reasons.some(({ reason }) => !reason)) {
    return null;
  }
  const isOneOfMany = all.length > 1;
  return (
    <Notice
      label="Laptop"
      icon={<LaptopIcon />}
      title={isOneOfMany ? "Waiting for one of the laptops" : "Waiting for the laptop"}
    >
      <div className="flex flex-col gap-1 wrap-anywhere">
        {reasons.map(({ name, reason }) => (
          <div key={name}>
            {name && <strong>{name}</strong>}
            {!name && (isOneOfMany ? "The laptop without a name" : "The laptop")} {reason}
          </div>
        ))}
        <div>The songs wait, and the work goes on by itself.</div>
      </div>
    </Notice>
  );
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
