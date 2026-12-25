import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { environmentPresentations } from "../../state/presentation";
import { providerClients } from "../settings/providerDriverMeta";
import { ClaudeAI, OpenAI } from "../Icons";
import { barColor } from "../usage/UsageLimits";
import { useSidebarMobile } from "../ui/sidebar";

interface UsageRow {
  readonly id: string;
  readonly label: string;
  readonly left: number;
  readonly reset: string | null;
}

interface UsageSection {
  readonly key: string;
  readonly driver: string;
  readonly label: string;
  readonly plan: string | null;
  readonly color: string;
  readonly rows: readonly UsageRow[];
}

function fillClass(left: number): string {
  if (left <= 10) return "bg-red-400";
  if (left <= 30) return "bg-amber-400";
  return "bg-emerald-400";
}

function shortPlan(plan: string): string | null {
  const short = plan.replace(/\b(claude|chatgpt|subscription|plan)\b/gi, "").trim();
  return short ? short.charAt(0).toUpperCase() + short.slice(1) : null;
}

function compactDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(hours / 24)}d${hours % 24}h`;
}

export function SidebarProviderUsage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onOpenUsage = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/usage" });
  };
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  // The tick is UTC without its offset; read bare, it would parse as local time.
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const sections: UsageSection[] = [];

  const accounts = collectLimitAccounts(presentations).filter(
    ({ driver }) => driver === "claudeAgent" || driver === "codex",
  );
  const pools = collectLimitPools(accounts, now);

  for (const driver of ["claudeAgent", "codex"]) {
    const pool = pools.find((pool) => pool.driver === driver);
    if (!pool) continue;
    const rows = displayLimitWindows(pool).map((window) => {
      const nextReset = window.resets.find(({ at }) => at > now);
      return {
        id: window.id,
        label: window.label,
        left: Math.round(window.remainingPercent),
        reset: nextReset ? compactDuration(nextReset.at - now) : null,
      };
    });
    if (rows.length === 0) continue;
    const plan = pool.accounts.find((account) => account.plan)?.plan;
    sections.push({
      key: `provider:${pool.driver}`,
      driver: pool.driver,
      label: providerClients.get(pool.driver)?.label ?? String(pool.driver),
      plan: plan ? shortPlan(plan) : null,
      color: barColor(pool.driver),
      rows,
    });
  }

  if (sections.length === 0) return null;

  return (
    <ul className="flex w-full shrink-0 flex-col gap-1.5 px-2 pb-2">
      {sections.map(({ key, driver, label, plan, color, rows }) => (
        <li key={key} className="min-w-0">
          <button
            type="button"
            onClick={onOpenUsage}
            aria-label={gt`${{ label }} usage`}
            className="group flex w-full min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors duration-150 hover:border-foreground/25 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="flex size-5 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: color }}
              >
                {driver === "claudeAgent" ? (
                  <ClaudeAI className="size-3 fill-white" />
                ) : (
                  <OpenAI className="size-3 text-background" />
                )}
              </span>
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 text-sm font-semibold">{label}</span>
                {plan ? <span className="truncate text-muted-foreground">{plan}</span> : null}
              </span>
            </span>
            {rows.map(({ id, label: rowLabel, left, reset }) => (
              <span
                key={id}
                role="img"
                aria-label={
                  reset
                    ? gt`${{ rowLabel }}: ${{ left }}% left, resets in ${{ reset }}`
                    : gt`${{ rowLabel }}: ${{ left }}% left`
                }
                className="flex w-full min-w-0 flex-col gap-1"
              >
                <span className="flex w-full min-w-0 items-baseline gap-1.5 tabular-nums">
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {rowLabel}
                    {reset ? <span className="text-muted-foreground/60"> · {reset}</span> : null}
                  </span>
                  <span className="shrink-0 font-semibold">{left}%</span>
                </span>
                <span
                  aria-hidden
                  className="block h-1 w-full overflow-hidden rounded-full bg-muted group-hover:bg-background"
                >
                  <span
                    className={`block h-full rounded-full ${fillClass(left)}`}
                    style={{ width: `${Math.min(100, Math.max(left, 1))}%` }}
                  />
                </span>
              </span>
            ))}
          </button>
        </li>
      ))}
    </ul>
  );
}
