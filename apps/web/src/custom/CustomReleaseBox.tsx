// Fork only. The custom changes of a fork release, kept apart from the official changelog.
import { T } from "gt-react";

/** "**Usage cards.** Text" reads as "Usage cards", so the box stays short. */
function headline(item: string): string {
  const bold = /^\*\*([^*]+)\*\*/.exec(item)?.[1] ?? item;
  return bold.replace(/[.:]\s*$/, "");
}

export function CustomReleaseBox({ items }: { readonly items: ReadonlyArray<string> }) {
  return (
    <div className="mb-3 rounded-lg border border-info/30 bg-info/8 px-2.5 py-2 text-xs leading-5">
      <div className="font-semibold text-info-foreground">
        <T>Your changes</T>
      </div>
      <ul className="mt-0.5 space-y-0.5 pl-4 text-popover-foreground/90">
        {items.map((item) => (
          <li key={item} className="list-disc break-words">
            {headline(item)}
          </li>
        ))}
      </ul>
    </div>
  );
}
