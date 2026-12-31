/** A length as minutes and seconds, such as 4:05. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** A moment such as "25 December at 10:12", with the year if it isn't this one. */
export function moment(time: Date): string {
  const thisYear = time.getFullYear() === new Date().getFullYear();
  return time.toLocaleString("en-GB", {
    ...{ day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
    year: thisYear ? undefined : "numeric",
  });
}
