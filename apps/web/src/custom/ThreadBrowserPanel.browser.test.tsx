// oxlint-disable t3code/no-mock-soup-in-tests -- Fork browser test predating this rule; mocks keep it self-contained.
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../test/render";
import { ThreadBrowserPanel } from "./ThreadBrowserPanel";

const icon = (fill: string, letter: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${fill}"/><text x="8" y="12" font-size="10" font-family="sans-serif" text-anchor="middle" fill="white">${letter}</text></svg>`,
  )}`;

const tab = (tabId: string, url: string, title: string, profileId?: string) => ({
  threadId: "thread-1",
  tabId,
  navStatus: { _tag: "Success", url, title },
  canGoBack: false,
  canGoForward: false,
  ...(profileId ? { profileId } : {}),
  updatedAt: "2026-12-10T12:00:00.000Z",
});

vi.mock("../previewStateStore", () => ({
  useThreadPreviewState: () => ({
    sessions: {
      a: tab("a", "https://www.tiktok.com/upload", "TikTok Studio", "work"),
      b: tab("b", "https://github.com/baptistepenel/t3code", "baptistepenel/t3code", "work"),
      c: tab("c", "http://localhost:5173/", "Vinted Offre — dev"),
    },
    activeTabId: "a",
    suppressedTabIds: new Set(),
    desktopByTabId: {
      a: { favicon: { dataUrl: icon("#111", "T") } },
      b: { favicon: { dataUrl: icon("#24292f", "G") } },
    },
  }),
}));

vi.mock("../hooks/useSettings", () => ({
  useClientSettings: (select: (settings: unknown) => unknown) =>
    select({ browserProfiles: [{ id: "work", name: "Pro", kind: "persistent" }] }),
}));

it("shows the active tab's profile with its social accounts", async () => {
  window.customBrowser = {
    accounts: async ({ profileId }) =>
      profileId === "work"
        ? [
            { service: "TikTok", domain: "tiktok.com", name: "baptiste.design" },
            { service: "Instagram", domain: "instagram.com", name: null },
          ]
        : [],
  };
  const screen = await render(
    <div className="w-[300px] rounded-xl border bg-background text-foreground">
      <ThreadBrowserPanel
        environmentId={EnvironmentId.make("env-1")}
        threadId={ThreadId.make("thread-1")}
      />
    </div>,
  );
  await expect.element(screen.getByText("@baptiste.design")).toBeVisible();
  await expect.element(screen.getByText("Pro")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Default");
  expect(screen.container.textContent).not.toContain("localhost");
  await screen.getByRole("button", { name: "Browser profile: Pro" }).click();
  await expect.element(screen.getByRole("menuitemradio", { name: "Incognito" })).toBeVisible();
  await expect.element(screen.getByRole("menuitemradio", { name: "Default" })).toBeVisible();
});
