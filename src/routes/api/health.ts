import { createFileRoute } from "@tanstack/react-router";
import { armonic } from "~/server/armonic";
import { appVersion } from "~/server/version";

// Used by Docker, the tests and the update script to see that the app is up, and which version
// is running. It fails if the database can't be opened, so that the previous version returns.
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const folder = await armonic().folder.state();
        const unreachableFolder = folder.status === "unreachable" ? folder.path : undefined;
        return Response.json(
          { status: "ok", version: appVersion(), unreachableFolder },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
