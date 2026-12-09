import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

vi.mock("../ui/sidebar", () => ({
  useSidebarMobile: () => ({ isMobile: false, setOpenMobile: vi.fn() }),
}));

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProviderUsage } from "./SidebarProviderUsage";

vi.mock("../../state/presentation", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../state/presentation")>();
  const { Atom } = await import("effect/reactivity");
  const checkedAt = new Date().toISOString();
  const provider: ServerProvider = {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    displayName: "Codex",
    enabled: true,
    installed: true,
    version: "0.164.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt,
      windows: [
        { id: "session", kind: "session", label: "5-hour", usedPercent: 20 },
        { id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 75 },
      ],
    },
  };
  return {
    ...original,
    environmentPresentations: {
      ...original.environmentPresentations,
      presentationsWithProvidersAtom: Atom.make(
        new Map([
          [
            EnvironmentId.make("desk"),
            {
              entry: { target: { label: "Desk" } },
              serverConfig: {
                providers: [
                  provider,
                  {
                    ...provider,
                    instanceId: ProviderInstanceId.make("claude"),
                    driver: ProviderDriverKind.make("claudeAgent"),
                    displayName: "Claude",
                  },
                ],
              },
            },
          ],
        ]),
      ),
    },
  };
});

it("shows every window per provider, Claude above Codex, and opens Usage when clicked", async () => {
  await using screen = await render(<SidebarProviderUsage />);
  const navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);

  await expect.element(screen.getByText("Claude")).toBeVisible();
  await expect.element(screen.getByText("Codex")).toBeVisible();
  expect(screen.getByRole("img", { name: /5-hour: 20% used/ }).elements()).toHaveLength(2);
  expect(screen.getByRole("img", { name: /Weekly: 75% used/ }).elements()).toHaveLength(2);

  const claude = screen.getByText("Claude").element().getBoundingClientRect();
  const codex = screen.getByText("Codex").element().getBoundingClientRect();
  expect(claude.bottom).toBeLessThanOrEqual(codex.top);

  expect(screen.getByRole("button").elements()).toHaveLength(2);
  await screen.getByRole("button", { name: "Codex usage" }).click();
  expect(navigate).toHaveBeenCalledWith({ to: "/usage" });
});
