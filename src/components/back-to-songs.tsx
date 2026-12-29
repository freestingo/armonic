import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { buttonVariants } from "~/components/ui/button";

/** The way back to the list. */
export function BackToSongs() {
  return (
    <Link to="/" className={buttonVariants({ variant: "ghost" })}>
      <ArrowLeftIcon data-icon="inline-start" />
      <span className="phone:sr-only">Songs</span>
    </Link>
  );
}
