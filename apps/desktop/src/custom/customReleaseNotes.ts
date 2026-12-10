// Fork only. custom-release.sh lists the custom changes under this heading in each fork release,
// so the update bubble can show them apart from the official ones.
export const CUSTOM_RELEASE_HEADING = "Your changes";

/** Whether a markdown heading line opens the custom changes; any other heading closes them. */
export function isCustomReleaseHeading(line: string): boolean {
  return (
    line
      .replace(/^#{1,6}\s+/, "")
      .replace(/[*_`]/g, "")
      .trim()
      .toLowerCase() === CUSTOM_RELEASE_HEADING.toLowerCase()
  );
}
