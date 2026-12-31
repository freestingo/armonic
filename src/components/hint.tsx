import type { ReactElement } from "react";
import { Kbd } from "~/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

type Props = {
  text: string;
  /** The key on the computer's keyboard that does the same. */
  shortcut?: string;
  /** What it explains, such as a button. */
  children: ReactElement;
};

/** Explains something to whoever rests the mouse on it. */
export function Hint({ text, shortcut, children }: Props) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {text}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
