import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "~/components/ui/button";

type Props = ComponentProps<typeof Button> & { icon: LucideIcon; text: string };

/** A button with a picture and a text. On a phone, there's only space for the picture. */
export function CompactButton({ icon: Icon, text, ...button }: Props) {
  return (
    <Button
      variant="outline"
      className="phone:px-0 phone:has-data-[icon=inline-start]:pl-0"
      {...button}
    >
      <Icon data-icon="inline-start" />
      <span className="phone:sr-only">{text}</span>
    </Button>
  );
}
