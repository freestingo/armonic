import { createFileRoute } from "@tanstack/react-router";
import { createCsrfMiddleware } from "@tanstack/react-start";
import { addSong } from "~/server/add-song";

// A server route and not a server function, because only this way the page can see how much of a
// song has arrived.
export const Route = createFileRoute("/api/songs")({
  server: {
    middleware: [createCsrfMiddleware()],
    handlers: { POST: ({ request }) => addSong(request) },
  },
});
