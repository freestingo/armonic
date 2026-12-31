import { Link } from "@tanstack/react-router";
import { FileQuestionMarkIcon } from "lucide-react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";

export function NotFound() {
  return (
    <main className="flex min-h-dvh">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileQuestionMarkIcon />
          </EmptyMedia>
          <EmptyTitle>
            <h1>This page doesn't exist</h1>
          </EmptyTitle>
          <EmptyDescription>
            <Link to="/">Go to the start page</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </main>
  );
}
