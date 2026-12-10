import { describe, expect, it } from "vite-plus/test";

import { detectAccounts, partitionFor } from "./browserAccounts.ts";

describe("partitionFor", () => {
  it("keeps the default profile on the environment's own partition", () => {
    expect(partitionFor("env-1", undefined)).toMatch(/^persist:t3code-preview-[0-9a-f]{20}$/);
    expect(partitionFor("env-1", "default")).toBe(partitionFor("env-1", undefined));
  });

  it("gives named and incognito profiles their own partitions", () => {
    expect(partitionFor("env-1", "work")).toMatch(/^persist:t3code-preview-profile-[0-9a-f]{20}$/);
    expect(partitionFor("env-1", "incognito")).toMatch(
      /^t3code-preview-ephemeral-profile-[0-9a-f]{20}$/,
    );
  });
});

describe("detectAccounts", () => {
  it("finds signed-in services and the names some cookies carry", () => {
    const accounts = detectAccounts([
      { name: "sessionid", value: "x", domain: ".tiktok.com" },
      { name: "user_session", value: "y", domain: "github.com" },
      { name: "dotcom_user", value: "octocat", domain: ".github.com" },
      { name: "sessionid", value: "", domain: ".instagram.com" },
      { name: "li_at", value: "z", domain: ".notlinkedin.com" },
    ]);
    expect(accounts).toEqual([
      { service: "TikTok", domain: "tiktok.com", name: null },
      { service: "GitHub", domain: "github.com", name: "octocat" },
    ]);
  });
});
