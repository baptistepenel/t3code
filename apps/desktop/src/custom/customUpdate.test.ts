import { describe, expect, it } from "vite-plus/test";

import { compareNightly, parseReleaseHeadlines, stepFromLog } from "./customUpdate.ts";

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

describe("parseReleaseHeadlines", () => {
  it("keeps the bold lead of each bullet", () => {
    const body = "Nightly\n\n- **Usage cards.** Click one.\n- plain line\n* **Faster start**: yes";
    expect(parseReleaseHeadlines(body)).toEqual(["Usage cards", "Faster start"]);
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
