/**
 * Keeps the screen from going dark, until the function that it returns gets called. Some browsers
 * can't do that, and then nothing happens.
 */
export function keepScreenOn(): () => void {
  const over = new AbortController();
  const { signal } = over;
  let lock: WakeLockSentinel | undefined;
  const ask = async () => {
    // The browser lets go of the screen when nobody sees the page. So this asks again afterwards.
    if (document.visibilityState === "visible") {
      lock = await navigator.wakeLock.request("screen");
      if (signal.aborted) {
        await lock.release();
      }
    }
  };
  const askPatiently = () => void ask().catch(() => {});
  askPatiently();
  document.addEventListener("visibilitychange", askPatiently, { signal });
  return () => {
    over.abort();
    void lock?.release().catch(() => {});
  };
}
