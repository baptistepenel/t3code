// Fork only. The update bubble's wording for an official nightly with your changes on top: it
// downloads like any update, and installing it builds your version.
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";

export function customBuildTitle(
  state: DesktopUpdateState,
  resolve: MessageResolver,
): string | null {
  if (!state.customBuild) return null;
  if (state.status === "downloaded") return resolve(msg("Build my version"));
  // Without a downloaded version this is the download itself, worded like any other.
  if (state.status === "downloading" && state.downloadedVersion) {
    return state.downloadPercent === 100
      ? resolve(msg("Installing your version…"))
      : resolve(
          msg`Building your version (${{ percent: Math.floor(state.downloadPercent ?? 0) }}%)`,
        );
  }
  if (state.status === "error") return state.message ?? resolve(msg("Update failed"));
  return null;
}

export function customBuildConfirmation(
  state: Pick<DesktopUpdateState, "customBuild" | "downloadedVersion">,
  resolve: MessageResolver,
): string | null {
  if (!state.customBuild) return null;
  return resolve(
    msg`Build your version of ${{ version: state.downloadedVersion ?? "" }}?

It takes about 10 minutes, then T3 Code restarts on its own. Any running tasks will be interrupted.`,
  );
}
