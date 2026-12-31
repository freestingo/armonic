import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { LoadFailed } from "~/load-failed";
import { NotFound } from "~/not-found";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: {
      // Armonic can be within reach although the browser believes that this device is offline.
      queries: { networkMode: "always", retry: false },
      mutations: { networkMode: "always" },
    },
  });
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Otherwise, someone who comes back to a page first sees what was there the last time.
    defaultStaleReloadMode: "blocking",
    // Only the queries decide how long something is fresh.
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: LoadFailed,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
