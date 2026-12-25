// Fork only. The update bubble's wording for an official nightly with your changes on top: it
// downloads like any update, builds in the background, then waits for a click to restart.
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
      ? resolve(msg("Getting your version ready to install…"))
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

It takes about 10 minutes in the background, and you can keep working. T3 Code restarts only when you click to install.`,
  );
}
