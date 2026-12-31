import { queryOptions } from "@tanstack/react-query";
import { getLibrary, getSong } from "~/server/library.functions";

/**
 * The laptops and other devices change songs too, so the pages ask for news after so many
 * milliseconds, as long as someone sees them. If Armonic doesn't answer, what's there stays.
 */
const EVERY = 2000;

/** All songs, and whatever they're waiting for. */
export const libraryQuery = queryOptions({
  queryKey: ["library"],
  queryFn: () => getLibrary(),
  refetchInterval: EVERY,
  staleTime: EVERY,
});

/** One song, or null if someone has deleted it. */
export const songQuery = (id: string) =>
  queryOptions({
    queryKey: ["song", id],
    queryFn: async () => (await getSong({ data: id })) ?? null,
    refetchInterval: EVERY,
    staleTime: EVERY,
  });
