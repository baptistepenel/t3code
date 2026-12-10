// Fork only. Shows a custom build in the regular update bubble: an official nightly newer than
// this app reads as an available update with the official notes, and building it reads as a
// download. Once the fork release is up, the regular updater takes over.
import type { DesktopUpdateState } from "@t3tools/contracts";

import type { CustomUpdateState, CustomUpdateStep } from "./customUpdate.ts";

const STEP_PERCENT: Readonly<Record<CustomUpdateStep, number>> = {
  sync: 5,
  build: 25,
  package: 70,
  sign: 85,
  publish: 95,
  missing: 0,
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
  if (!custom || custom.phase === "idle" || nativeIsBusy(native)) return native;
  const offered = {
    ...native,
    availableVersion: custom.version,
    downloadedVersion: null,
    releaseNotes: custom.releaseNotes,
    omittedReleaseCount: custom.omittedReleaseCount,
    message: null,
    errorContext: null,
    customBuild: true,
  } satisfies DesktopUpdateState;
  switch (custom.phase) {
    case "available":
      return { ...offered, status: "available", downloadPercent: null, canRetry: false };
    case "building":
      return {
        ...offered,
        status: "downloading",
        downloadPercent: STEP_PERCENT[custom.step ?? "sync"],
        canRetry: false,
      };
    case "ready":
      // Published; the regular updater is about to find it on the fork.
      return { ...offered, status: "downloading", downloadPercent: 100, canRetry: false };
    case "error":
      return {
        ...offered,
        status: "error",
        downloadPercent: null,
        errorContext: "download",
        canRetry: true,
        message:
          custom.step === "missing"
            ? "The t3code folder was not found in ~/Developer."
            : "Building your version failed. Details: ~/.t3-custom-signing/last-build.log",
      };
  }
}

/** Whether the bubble's download button should start the custom build instead. */
export function shouldBuildOnDownload(
  native: DesktopUpdateState | null,
  custom: CustomUpdateState | null,
): boolean {
  if (!custom || (custom.phase !== "available" && custom.phase !== "error")) return false;
  return native === null || !nativeIsBusy(native);
}
