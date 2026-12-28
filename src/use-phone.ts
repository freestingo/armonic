import { useSyncExternalStore } from "react";

/** The same rule as for the variant `phone` in `styles.css`. */
const SMALL = "(width < 640px), (height < 450px)";

function subscribe(listener: () => void) {
  const screen = window.matchMedia(SMALL);
  screen.addEventListener("change", listener);
  return () => screen.removeEventListener("change", listener);
}

/** Whether this is a small screen, such as that of a phone, upright or sideways. */
export const usePhone = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(SMALL).matches,
    () => false,
  );
