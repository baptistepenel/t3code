import type { DesktopUpdateState } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { CustomUpdateState } from "./customUpdate.ts";
import { mergeUpdateState, shouldBuildOnDownload } from "./mergeUpdateState.ts";

const native: DesktopUpdateState = {
  enabled: true,
  status: "up-to-date",
  channel: "nightly",
  currentVersion: "0.1.16-nightly.20261209.5974",
  hostArch: "arm64",
  appArch: "arm64",
  runningUnderArm64Translation: false,
  availableVersion: null,
  downloadedVersion: null,
  releaseNotes: [],
  omittedReleaseCount: 0,
  downloadPercent: null,
  checkedAt: null,
  message: null,
  errorContext: null,
  canRetry: false,
};

const custom = (phase: CustomUpdateState["phase"], step: CustomUpdateState["step"] = null) =>
  ({
    phase,
    version: "0.1.16-nightly.20261210.6017",
    releaseNotes: [{ version: "0.1.16-nightly.20261210.6017", items: ["Faster"], totalItems: 1 }],
    omittedReleaseCount: 0,
    step,
  }) satisfies CustomUpdateState;

describe("mergeUpdateState", () => {
  it("offers an official nightly with its notes as an update to build", () => {
    const merged = mergeUpdateState(native, custom("available"));
    expect(merged).toMatchObject({
      status: "available",
      availableVersion: "0.1.16-nightly.20261210.6017",
      customBuild: true,
    });
    expect(merged.releaseNotes[0]?.items).toEqual(["Faster"]);
    expect(shouldBuildOnDownload(native, custom("available"))).toBe(true);
  });

  it("shows the build as a download in progress", () => {
    expect(mergeUpdateState(native, custom("building", "package"))).toMatchObject({
      status: "downloading",
      downloadPercent: 70,
    });
  });

  it("hands over to the regular updater once it offers the fork release", () => {
    const offered = { ...native, status: "available" as const, availableVersion: "x" };
    expect(mergeUpdateState(offered, custom("ready"))).toBe(offered);
    expect(shouldBuildOnDownload(offered, custom("available"))).toBe(false);
  });

  it("leaves the regular state alone when nothing is to build", () => {
    expect(mergeUpdateState(native, custom("idle"))).toBe(native);
  });
});
