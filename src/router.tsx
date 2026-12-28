import { createRouter } from "@tanstack/react-router";
import { LoadFailed } from "~/load-failed";
import { NotFound } from "~/not-found";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // Otherwise, someone who comes back to a page first sees what was there the last time.
    defaultStaleReloadMode: "blocking",
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: LoadFailed,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
