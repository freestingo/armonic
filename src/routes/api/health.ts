import { createFileRoute } from "@tanstack/react-router";
import { appVersion } from "~/server/version";

// Used by Docker, the tests and the update script to see that the app is up,
// and which version is running.
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          { status: "ok", version: appVersion() },
          { headers: { "cache-control": "no-store" } },
        ),
    },
  },
});
