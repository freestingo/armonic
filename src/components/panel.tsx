import { Popover } from "@base-ui/react/popover";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";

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
    <Popover.Root modal>
      <Popover.Trigger
        render={
          <Button variant="outline" aria-label={label} className="phone:gap-1 phone:px-2.5" />
        }
      >
        {sign}
      </Popover.Trigger>
      <Popover.Portal>
        {/* If it stuck out of the page after the phone is turned, the browser would zoom out. */}
        <Popover.Positioner
          align="end"
          sideOffset={50}
          collisionPadding={8}
          positionMethod="fixed"
          className="z-50"
        >
          <Popover.Popup
            aria-label={label}
            className="w-[min(24rem,calc(100vw-1rem))] rounded-xl bg-popover px-4 py-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
