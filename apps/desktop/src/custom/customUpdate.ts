// Fork only. Watches the official nightlies; when one is newer than this app, `custom-sync.sh`
// builds it with the custom changes on top and publishes it to the fork, whose release the
// normal update bubble then offers. State and progress reach the sidebar over IPC.
// @effect-diagnostics nodeBuiltinImport:off globalFetch:off globalTimers:off - A plain Electron module outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { DesktopUpdateReleaseNote } from "@t3tools/contracts";
import * as Electron from "electron";

import { normalizeDesktopUpdateReleaseNotes } from "../updates/releaseNotes.ts";

const OFFICIAL_REPOSITORY = "pingdotgg/t3code";
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const CHECK_DELAY_MS = 20 * 1000;
const NIGHTLY = /^(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/;

export type CustomUpdatePhase = "idle" | "available" | "building" | "ready" | "error";
export type CustomUpdateStep = "sync" | "build" | "package" | "sign" | "publish" | "missing";

export interface CustomUpdateState {
  readonly phase: CustomUpdatePhase;
  readonly version: string | null;
  /** The official release notes, shaped like the update bubble's own. */
  readonly releaseNotes: readonly DesktopUpdateReleaseNote[];
  readonly omittedReleaseCount: number;
  readonly step: CustomUpdateStep | null;
}

interface ReleaseSummary {
  readonly version: string;
  readonly body: string;
  readonly publishedAt: string | undefined;
}

export function parseNightly(version: string): readonly number[] | null {
  const match = NIGHTLY.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

/** Positive when `a` is a newer nightly than `b`; 0 when equal or not comparable. */
export function compareNightly(a: string, b: string): number {
  const left = parseNightly(a);
  const right = parseNightly(b);
  if (!left || !right) return 0;
  for (let index = 0; index < left.length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Maps the build log to the step the sidebar names. */
export function stepFromLog(log: string): CustomUpdateStep {
  if (/Published v/.test(log)) return "publish";
  if (/replacing existing signature|codesign/.test(log)) return "sign";
  if (/Building mac\/dmg|Staging release app/.test(log)) return "package";
  if (/\[desktop-artifact\]/.test(log)) return "build";
  return "sync";
}

function stateDirectory(): string {
  const directory = NodePath.join(NodeOS.homedir(), ".t3-custom-signing");
  NodeFS.mkdirSync(directory, { recursive: true });
  return directory;
}

function projectDirectory(): string {
  return (
    process.env.T3CODE_CUSTOM_PROJECT_DIR?.trim() ||
    NodePath.join(NodeOS.homedir(), "Developer", "t3code")
  );
}

/** The custom changes the build will add, as custom-release.sh lists them in the release. */
function readCustomNotes(): readonly string[] {
  try {
    return NodeFS.readFileSync(
      NodePath.join(projectDirectory(), "scripts", "custom-release-notes.md"),
      "utf8",
    )
      .split("\n")
      .filter((line) => /^\s*[-*]\s+/.test(line))
      .map((line) => line.replace(/^\s*[-*]\s+/, "").trim());
  } catch {
    return [];
  }
}

function forkRepository(): string | null {
  try {
    const feed = NodeFS.readFileSync(
      NodePath.join(process.resourcesPath, "app-update.yml"),
      "utf8",
    );
    const owner = /^owner:\s*(\S+)/m.exec(feed)?.[1];
    const repo = /^repo:\s*(\S+)/m.exec(feed)?.[1];
    return owner && repo ? `${owner}/${repo}` : null;
  } catch {
    return null;
  }
}

async function latestNightly(
  repository: string,
  requireMacArchive: boolean,
): Promise<ReleaseSummary | null> {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=15`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "t3code-custom-update" },
  });
  if (!response.ok) return null;
  const releases = (await response.json()) as ReadonlyArray<{
    readonly tag_name?: string;
    readonly body?: string | null;
    readonly draft?: boolean;
    readonly published_at?: string | null;
    readonly assets?: ReadonlyArray<{ readonly name?: string }>;
  }>;
  let best: ReleaseSummary | null = null;
  for (const release of releases) {
    const version = release.tag_name?.replace(/^v/, "") ?? "";
    if (release.draft || !parseNightly(version)) continue;
    if (requireMacArchive && !release.assets?.some((asset) => asset.name?.endsWith("-arm64.zip")))
      continue;
    if (!best || compareNightly(version, best.version) > 0) {
      best = {
        version,
        body: release.body ?? "",
        publishedAt: release.published_at ?? undefined,
      };
    }
  }
  return best;
}

const IDLE: CustomUpdateState = {
  phase: "idle",
  version: null,
  releaseNotes: [],
  omittedReleaseCount: 0,
  step: null,
};

let state: CustomUpdateState = IDLE;
let monitor: ReturnType<typeof setInterval> | null = null;

function publish(next: CustomUpdateState): void {
  state = next;
  for (const window of Electron.BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send("custom-update:state", state);
  }
}

function readLog(): string {
  try {
    return NodeFS.readFileSync(NodePath.join(stateDirectory(), "last-build.log"), "utf8").slice(
      -20000,
    );
  } catch {
    return "";
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function watchBuild(pid: number): void {
  if (monitor) clearInterval(monitor);
  monitor = setInterval(() => {
    const log = readLog();
    if (isAlive(pid)) {
      const step = stepFromLog(log);
      if (step !== state.step) publish({ ...state, step });
      return;
    }
    if (monitor) clearInterval(monitor);
    monitor = null;
    NodeFS.rmSync(NodePath.join(stateDirectory(), "build.pid"), { force: true });
    const done = /Published v|Already up to date/.test(log);
    publish({ ...state, phase: done ? "ready" : "error", step: null });
  }, 3000);
}

async function check(): Promise<CustomUpdateState> {
  if (state.phase === "building" || state.phase === "ready") return state;
  try {
    const official = await latestNightly(OFFICIAL_REPOSITORY, true);
    if (!official || compareNightly(official.version, Electron.app.getVersion()) <= 0) {
      publish(IDLE);
      return state;
    }
    // A build of this version may already be waiting on the fork: the normal bubble handles that.
    const fork = forkRepository();
    const mine = fork ? await latestNightly(fork, false) : null;
    if (mine && compareNightly(mine.version, official.version) >= 0) {
      publish(IDLE);
      return state;
    }
    const notes = normalizeDesktopUpdateReleaseNotes(
      official.body,
      official.version,
      "nightly",
      official.publishedAt,
    );
    const customItems = readCustomNotes();
    const releaseNotes = notes.releaseNotes.map((note, index) =>
      index === 0 && customItems.length > 0 ? { ...note, customItems } : note,
    );
    publish({ ...notes, releaseNotes, phase: "available", version: official.version, step: null });
  } catch {
    // Offline or rate limited: keep the last state and try again at the next interval.
  }
  return state;
}

function build(): CustomUpdateState {
  if (state.phase === "building") return state;
  const directory = projectDirectory();
  if (!NodeFS.existsSync(NodePath.join(directory, "scripts", "custom-sync.sh"))) {
    publish({ ...state, phase: "error", step: "missing" });
    return state;
  }
  const logPath = NodePath.join(stateDirectory(), "last-build.log");
  const log = NodeFS.openSync(logPath, "w");
  const home = NodeOS.homedir();
  const child = NodeChildProcess.spawn("/bin/bash", ["scripts/custom-sync.sh"], {
    cwd: directory,
    detached: true,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      PATH: [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        NodePath.join(home, ".cargo", "bin"),
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
      ].join(":"),
    },
  });
  NodeFS.closeSync(log);
  child.unref();
  if (child.pid) {
    NodeFS.writeFileSync(NodePath.join(stateDirectory(), "build.pid"), String(child.pid));
    watchBuild(child.pid);
  }
  publish({ ...state, phase: "building", step: "sync" });
  return state;
}

/** Picks up a build that was still running when the app last closed. */
function resumeBuild(): void {
  try {
    const pid = Number(NodeFS.readFileSync(NodePath.join(stateDirectory(), "build.pid"), "utf8"));
    if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) {
      state = { ...state, phase: "building", step: stepFromLog(readLog()) };
      watchBuild(pid);
    }
  } catch {
    // No build in flight.
  }
}

export function registerCustomUpdate(): void {
  Electron.ipcMain.handle("custom-update:get", () => state);
  Electron.ipcMain.handle("custom-update:check", () => check());
  Electron.ipcMain.handle("custom-update:build", () => build());
  void Electron.app.whenReady().then(() => {
    resumeBuild();
    setTimeout(() => void check(), CHECK_DELAY_MS);
    setInterval(() => void check(), CHECK_INTERVAL_MS);
  });
}
