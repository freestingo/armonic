import type { ComponentProps, CSSProperties } from "react";

type Props = Omit<ComponentProps<"button">, "value"> & {
  label: string;
  value: number;
  range: { min: number; max: number; step: number };
  onValue: (value: number) => void;
  /** It has no effect at the moment. */
  isOff?: boolean;
};

/** A slider with its name above it. The name is a button too, which does something of its own. */
export function Slider({ label, value, range, onValue, isOff, ...name }: Props) {
  const level = (value - range.min) / (range.max - range.min);
  return (
    <div
      data-off={isOff || undefined}
      className="group/slider min-w-0 flex-1 sm:w-30 phone:flex phone:w-full phone:items-center phone:gap-3"
    >
      <button
        type="button"
        className="flex h-6 max-w-full items-center gap-1.5 rounded-sm phone:h-11 phone:w-32 phone:shrink-0 text-xs phone:text-sm font-medium outline-none group-data-off/slider:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        {...name}
      />
      <input
        type="range"
        {...range}
        value={value}
        aria-label={label}
        onChange={({ target }) => onValue(target.valueAsNumber)}
        className="slider"
        style={{ "--level": level } as CSSProperties}
      />
    </div>
  );
}
