import { describe, expect, it } from "vite-plus/test";

import { compareNightly, stepFromLog, unreleasedCustomNotes } from "./customUpdate.ts";

describe("compareNightly", () => {
  it("orders by date then build number", () => {
    expect(
      compareNightly("0.1.16-nightly.20261209.5967", "0.1.16-nightly.20261209.5968"),
    ).toBeLessThan(0);
    expect(
      compareNightly("0.1.16-nightly.20261210.1", "0.1.16-nightly.20261209.5968"),
    ).toBeGreaterThan(0);
    expect(compareNightly("0.1.16-nightly.20261209.5968", "0.1.16-nightly.20261209.5968")).toBe(0);
  });

  it("treats non-nightly versions as equal", () => {
    expect(compareNightly("0.1.16", "0.1.16-nightly.20261209.5968")).toBe(0);
  });
});

describe("stepFromLog", () => {
  it("follows the build log", () => {
    expect(stepFromLog("")).toBe("sync");
    expect(stepFromLog("[desktop-artifact] x")).toBe("build");
    expect(stepFromLog("[desktop-artifact] Building mac/dmg")).toBe("package");
    expect(stepFromLog("Published v1")).toBe("publish");
  });
});

describe("unreleasedCustomNotes", () => {
  it("keeps only the custom changes no fork release has listed", () => {
    const shipped = "### Your changes\n- **Usage cards in the sidebar.** Old.";
    expect(
      unreleasedCustomNotes(
        ["**Usage cards in the sidebar.** Reworded.", "**New thing.** Fresh."],
        shipped,
      ),
    ).toEqual(["**New thing.** Fresh."]);
  });
});
