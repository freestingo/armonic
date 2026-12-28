import { createFileRoute } from "@tanstack/react-router";
import { sendPiece } from "~/server/recordings";

export const Route = createFileRoute("/api/songs/$id/$what/$piece")({
  server: {
    handlers: { GET: ({ params }) => sendPiece(params.id, params.what, params.piece) },
  },
});
