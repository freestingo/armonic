import { createFileRoute } from "@tanstack/react-router";
import { sendRecording } from "~/server/recordings";

export const Route = createFileRoute("/api/songs/$id/$what")({
  server: {
    handlers: { GET: ({ request, params }) => sendRecording(request, params.id, params.what) },
  },
});
