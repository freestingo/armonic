import { createFileRoute } from "@tanstack/react-router";
import { answerLaptop } from "~/server/laptop-api";

const answer = ({ request, params }: { request: Request; params: { _splat?: string } }) =>
  answerLaptop(request, params._splat ?? "");

// The laptop isn't a browser, so other websites can't make it do anything. It has a key instead.
export const Route = createFileRoute("/api/laptop/$")({
  server: { handlers: { GET: answer, POST: answer, PUT: answer } },
});
