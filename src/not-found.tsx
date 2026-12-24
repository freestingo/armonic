import { Link } from "@tanstack/react-router";

export function NotFound() {
  return (
    <main className="mx-auto grid max-w-5xl gap-2 px-6 py-12">
      <h1 className="text-2xl font-semibold">This page doesn't exist</h1>
      <p>
        <Link to="/" className="underline underline-offset-4">
          Go to the start page
        </Link>
      </p>
    </main>
  );
}
