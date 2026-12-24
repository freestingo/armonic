import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { appVersion } from "~/server/version";

const getVersion = createServerFn({ method: "GET" }).handler(() => appVersion());

export const Route = createFileRoute("/")({
  loader: () => getVersion(),
  component: Home,
});

function Home() {
  const version = Route.useLoaderData();
  return (
    <div className="grid gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">Armonic</h1>
      <p className="text-muted">The piano keyboard comes next.</p>
      <p className="text-sm text-muted">
        Version <span data-testid="version">{version}</span>
      </p>
    </div>
  );
}
