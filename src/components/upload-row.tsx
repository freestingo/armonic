import { Button } from "~/components/ui/button";
import { FieldError } from "~/components/ui/field";
import { Item, ItemActions, ItemContent, ItemTitle } from "~/components/ui/item";
import { Progress } from "~/components/ui/progress";
import { type Upload, uploads } from "~/songs/uploads";

/** A song that's on its way to Armonic, or why it didn't arrive. */
export function UploadRow({ upload: { id, title, share, problem } }: { upload: Upload }) {
  const percent = Math.floor(share * 100);
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <span className="truncate">{title}</span>
        </ItemTitle>
        {problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Progress value={percent} aria-label={`Uploading ${title}`} className="flex-1" />
            <span className="w-28 text-right tabular-nums">
              {percent < 100 ? `${percent}% uploaded` : "Almost done…"}
            </span>
          </div>
        )}
      </ItemContent>
      <ItemActions>
        {problem && (
          <Button variant="outline" onClick={() => uploads.tryAgain(id)}>
            Try again
          </Button>
        )}
        <Button variant="ghost" onClick={() => uploads.remove(id)}>
          {problem ? "Remove" : "Cancel"}
        </Button>
      </ItemActions>
    </Item>
  );
}
