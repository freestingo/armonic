type Input = {
  pr: { number: string; commit: string };
  scenes: { title: string; startsAt: number }[];
};
export function videoPage(input: Input): string;
export function commentWithLink(input: Input): string;
