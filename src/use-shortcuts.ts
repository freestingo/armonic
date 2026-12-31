import { useEffect, useEffectEvent } from "react";

/** Lets keys on the computer's keyboard do something, wherever the last click was. */
export function useShortcuts(shortcuts: Record<string, () => void>) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const action = shortcuts[event.key];
    const hasModifier = event.ctrlKey || event.altKey || event.metaKey;
    // In a menu, the arrow keys and the space bar already have a meaning.
    const isInMenu = event.target instanceof Element && event.target.closest("[role=menu]");
    if (!action || hasModifier || isInMenu) {
      return;
    }
    // Otherwise, the space bar would also press the button that was clicked last.
    event.preventDefault();
    if (event.key !== " " || !event.repeat) {
      action();
    }
  });
  useEffect(() => {
    // Before anything on the page hears of it. A slider would use the arrow keys itself, and not
    // pass them on.
    const first = { capture: true };
    window.addEventListener("keydown", onKey, first);
    return () => window.removeEventListener("keydown", onKey, first);
  }, []);
}
