import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";

type Props = {
  label: string;
  /** What's on the button that opens it. */
  sign: ReactNode;
  children: ReactNode;
};

/**
 * Sliders that only show up after a tap on a button, because a phone has no space for them. They
 * lie over the falling notes, below the strip. A tap next to them closes them, and does nothing
 * else.
 */
export function Panel({ label, sign, children }: Props) {
  return (
    <Popover modal>
      <PopoverTrigger render={<Button variant="outline" aria-label={label} />}>
        {sign}
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="end"
        sideOffset={50}
        // The popover stays 5 pixels away from the edge of the screen, on both sides.
        className="w-[min(24rem,calc(100vw-10px))]"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
