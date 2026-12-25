import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";

import {
  getDesktopUpdateActionError,
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateInstallConfirmationMessage,
  installDesktopUpdate,
} from "../components/desktopUpdate.logic";

const building: DesktopUpdateState = {
  enabled: true,
  status: "downloading",
  channel: "nightly",
  currentVersion: "1.0.0",
  hostArch: "arm64",
  appArch: "arm64",
  runningUnderArm64Translation: false,
  availableVersion: "1.1.0",
  downloadedVersion: "1.1.0",
  releaseNotes: [],
  omittedReleaseCount: 0,
  downloadPercent: 5,
  checkedAt: null,
  message: null,
  errorContext: null,
  canRetry: false,
  customBuild: true,
};

describe("custom build in the update bubble", () => {
  it("frees the button as soon as the build starts, without an error", async () => {
    const result = await installDesktopUpdate(
      {
        onUpdateState: () => () => undefined,
        installUpdate: async () => ({ accepted: false, completed: false, state: building }),
      },
      "1.1.0",
    );
    expect(result.accepted).toBe(false);
    expect(getDesktopUpdateActionError(result, "1.1.0")).toBeNull();
  });

  it("asks before the build, then before the restart like any update", () => {
    expect(getDesktopUpdateInstallConfirmationMessage(building)).toContain("keep working");
    const { customBuild: _, ...regular } = building;
    const built: DesktopUpdateState = { ...regular, status: "downloaded" };
    expect(getDesktopUpdateButtonTooltip(built)).toContain("Click to restart and install");
    expect(getDesktopUpdateInstallConfirmationMessage(built)).toContain("restart T3 Code");
  });
});
