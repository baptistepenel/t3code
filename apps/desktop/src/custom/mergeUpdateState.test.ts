import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";

import type { CustomUpdateState } from "./customUpdate.ts";
import { customRunFor, mergeUpdateState } from "./mergeUpdateState.ts";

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

const custom = (
  phase: CustomUpdateState["phase"],
  step: CustomUpdateState["step"] = null,
  failedAt: CustomUpdateState["failedAt"] = null,
) =>
  ({
    phase,
    version: "0.1.16-nightly.20261210.6017",
    releaseNotes: [{ version: "0.1.16-nightly.20261210.6017", items: ["Faster"], totalItems: 1 }],
    omittedReleaseCount: 0,
    step,
    failedAt,
  }) satisfies CustomUpdateState;

describe("mergeUpdateState", () => {
  it("offers an official nightly with its notes as a regular download", () => {
    const merged = mergeUpdateState(native, custom("available"));
    expect(merged).toMatchObject({
      status: "available",
      availableVersion: "0.1.16-nightly.20261210.6017",
      customBuild: true,
    });
    expect(merged.releaseNotes[0]?.items).toEqual(["Faster"]);
    expect(customRunFor("download", native, custom("available"))).toBe("prepare");
    expect(customRunFor("install", native, custom("available"))).toBeNull();
  });

  it("reads prepared sources as a downloaded update whose install builds", () => {
    expect(mergeUpdateState(native, custom("prepared"))).toMatchObject({
      status: "downloaded",
      downloadedVersion: "0.1.16-nightly.20261210.6017",
    });
    expect(customRunFor("install", native, custom("prepared"))).toBe("build");
  });

  it("shows the build as progress", () => {
    expect(mergeUpdateState(native, custom("building", "package"))).toMatchObject({
      status: "downloading",
      downloadPercent: 70,
    });
  });

  it("keeps the bubble while the published build downloads, then offers the regular restart", () => {
    const offered = { ...native, status: "available" as const, availableVersion: "x" };
    expect(mergeUpdateState(offered, custom("ready"))).toMatchObject({
      status: "downloading",
      customBuild: true,
    });
    expect(mergeUpdateState(offered, custom("available"))).toBe(offered);
    const downloaded = { ...native, status: "downloaded" as const, downloadedVersion: "x" };
    expect(mergeUpdateState(downloaded, custom("ready"))).toBe(downloaded);
    expect(customRunFor("download", offered, custom("available"))).toBeNull();
  });

  it("retries the step that failed", () => {
    expect(mergeUpdateState(native, custom("error", null, "prepare")).errorContext).toBe(
      "download",
    );
    expect(customRunFor("download", native, custom("error", null, "prepare"))).toBe("prepare");
    expect(mergeUpdateState(native, custom("error", null, "build"))).toMatchObject({
      errorContext: "install",
      downloadedVersion: "0.1.16-nightly.20261210.6017",
    });
    expect(customRunFor("install", native, custom("error", null, "build"))).toBe("build");
  });

  it("leaves the regular state alone when nothing is to build", () => {
    expect(mergeUpdateState(native, custom("idle"))).toBe(native);
  });
});
