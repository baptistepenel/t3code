// Fork only. The update bubble's wording while it offers an official nightly to build locally.
import type { DesktopUpdateState } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";

export function customBuildTitle(
  state: DesktopUpdateState,
  resolve: MessageResolver,
): string | null {
  if (!state.customBuild) return null;
  if (state.status === "available") return resolve(msg("Build my version"));
  if (state.status === "downloading") {
    return state.downloadPercent === 100
      ? resolve(msg("Your version is published. Getting it ready…"))
      : resolve(
          msg`Building your version (${{ percent: Math.floor(state.downloadPercent ?? 0) }}%)`,
        );
  }
  if (state.status === "error")
    return state.message ?? resolve(msg("Building your version failed"));
  return null;
}
