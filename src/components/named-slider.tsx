import { cn } from "cn";
import { type ReactNode, useId } from "react";
import { Field } from "~/components/ui/field";
import { Slider } from "~/components/ui/slider";
import { usePhone } from "~/use-phone";

type Props = {
  /** The button with its name, which does something of its own. It has to have this id. */
  name: (id: string) => ReactNode;
  value: number;
  range: { min: number; max: number; step: number };
  onValue: (value: number) => void;
  /** It has no effect at the moment. */
  isOff?: boolean;
};

/** A slider with its name above it, or next to it on a phone. */
export function NamedSlider({ name, value, range, onValue, isOff }: Props) {
  const id = useId();
  const phone = usePhone();
  return (
    <Field
      orientation={phone ? "horizontal" : "vertical"}
      className={cn("min-w-0", phone ? "gap-3" : "w-32 gap-1")}
    >
      {name(id)}
      <Slider
        aria-labelledby={id}
        value={[value]}
        {...range}
        onValueChange={(next) => onValue([next].flat()[0] ?? value)}
        className={cn("min-w-0 flex-1", isOff && "opacity-50 grayscale")}
      />
    </Field>
  );
}
