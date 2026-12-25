// Fork only. Shows a custom build in the regular update bubble, with the regular steps: an
// official nightly newer than this app reads as an available update with the official notes;
// downloading prepares its sources; "Build my version" builds and publishes it to the fork. The
// regular updater then downloads it, and its usual restart button installs it.
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";

import type { CustomUpdateState, CustomUpdateStep } from "./customUpdate.ts";

const STEP_PERCENT: Readonly<Record<CustomUpdateStep, number>> = {
  sync: 5,
  build: 25,
  package: 70,
  sign: 85,
  publish: 95,
  missing: 0,
  conflict: 0,
};

/** The regular updater keeps the bubble whenever it has something of its own to offer. */
function nativeIsBusy(native: DesktopUpdateState): boolean {
  return (
    native.status === "available" ||
    native.status === "downloading" ||
    native.status === "downloaded" ||
    native.status === "disabled"
  );
}

export function mergeUpdateState(
  native: DesktopUpdateState,
  custom: CustomUpdateState | null,
): DesktopUpdateState {
  if (!custom || custom.phase === "idle") return native;
  // Published: the regular updater fetches the fork release while the bubble shows progress.
  // Once downloaded (or failed), the regular bubble takes over and offers to restart or retry.
  if (custom.phase === "ready" && (native.status === "error" || native.status === "downloaded"))
    return native;
  if (custom.phase !== "ready" && nativeIsBusy(native)) return native;
  const offered = {
    ...native,
    availableVersion: custom.version,
    downloadedVersion: null,
    releaseNotes: custom.releaseNotes,
    omittedReleaseCount: custom.omittedReleaseCount,
    message: null,
    errorContext: null,
    canRetry: false,
    customBuild: true,
  } satisfies DesktopUpdateState;
  switch (custom.phase) {
    case "available":
      return { ...offered, status: "available", downloadPercent: null };
    case "preparing":
      return { ...offered, status: "downloading", downloadPercent: null };
    case "prepared":
      return {
        ...offered,
        status: "downloaded",
        downloadedVersion: custom.version,
        downloadPercent: 100,
      };
    case "building":
      return {
        ...offered,
        status: "downloading",
        downloadedVersion: custom.version,
        downloadPercent: STEP_PERCENT[custom.step ?? "sync"],
      };
    case "ready":
      return {
        ...offered,
        status: "downloading",
        downloadedVersion: custom.version,
        downloadPercent: 100,
      };
    case "error": {
      const install = custom.failedAt === "build";
      return {
        ...offered,
        status: "error",
        downloadedVersion: install ? custom.version : null,
        downloadPercent: null,
        errorContext: install ? "install" : "download",
        canRetry: true,
        message:
          custom.step === "missing"
            ? "The t3code folder was not found in ~/Developer."
            : custom.step === "conflict"
              ? "This official update conflicts with your changes. Ask Claude to merge them, then retry."
              : install
                ? "Building your version failed. Details: ~/.t3-custom-signing/last-build.log"
                : "Preparing the update failed. Details: ~/.t3-custom-signing/last-build.log",
      };
    }
  }
}

/** Which custom run the bubble's button starts instead of the regular action, if any. */
export function customRunFor(
  action: "download" | "install",
  native: DesktopUpdateState | null,
  custom: CustomUpdateState | null,
): "prepare" | "build" | null {
  if (!custom || (native !== null && nativeIsBusy(native))) return null;
  if (action === "download") {
    const retry = custom.phase === "error" && custom.failedAt !== "build";
    return custom.phase === "available" || retry ? "prepare" : null;
  }
  const retry = custom.phase === "error" && custom.failedAt === "build";
  return custom.phase === "prepared" || retry ? "build" : null;
}
