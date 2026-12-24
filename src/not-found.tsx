import { Link } from "@tanstack/react-router";

export function NotFound() {
  return (
    <div className="grid gap-2">
      <h1 className="text-2xl font-semibold">This page doesn't exist</h1>
      <p>
        <Link to="/" className="underline underline-offset-4">
          Go to the start page
        </Link>
      </p>
    </div>
  );
}
