// Fork only. Watches the official nightlies; when one is newer than this app, the update bubble
// offers it like a regular update. Downloading runs `custom-sync.sh prepare` (fetch the official
// sources, replay the custom commits); installing runs `custom-sync.sh build` (build, sign, publish
// to the fork), after which the regular updater installs the fork release. State reaches the sidebar over IPC.
// oxlint-disable effecttsgo/node-builtin-import -- A plain Electron module outside the Effect runtime.
// oxlint-disable effecttsgo/global-fetch -- A plain Electron module outside the Effect runtime.
// oxlint-disable effecttsgo/global-timers -- A plain Electron module outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { DesktopUpdateReleaseNote } from "@t3tools/contracts/ipc";
import * as Electron from "electron";

import { normalizeDesktopUpdateReleaseNotes } from "../updates/releaseNotes.ts";

const OFFICIAL_REPOSITORY = "pingdotgg/t3code";
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const CHECK_DELAY_MS = 20 * 1000;
const NIGHTLY = /^(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/;

export type CustomUpdatePhase =
  | "idle"
  | "available"
  | "preparing"
  | "prepared"
  | "building"
  | "ready"
  | "error";
type RunMode = "prepare" | "build";
export type CustomUpdateStep =
  | "sync"
  | "build"
  | "package"
  | "sign"
  | "publish"
  | "missing"
  | "conflict";

export interface CustomUpdateState {
  readonly phase: CustomUpdatePhase;
  readonly version: string | null;
  /** The official release notes, shaped like the update bubble's own. */
  readonly releaseNotes: readonly DesktopUpdateReleaseNote[];
  readonly omittedReleaseCount: number;
  readonly step: CustomUpdateStep | null;
  /** Which run an error came from: the download (prepare) or the install (build). */
  readonly failedAt: RunMode | null;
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

/** The custom changes no fork release has listed yet, as custom-release.sh would add them. */
export function unreleasedCustomNotes(notes: readonly string[], shipped: string): string[] {
  return notes.filter((item) => {
    const headline = /^\*\*([^*]+)\*\*/.exec(item)?.[1];
    return !headline || !shipped.includes(`**${headline}**`);
  });
}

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

type GitHubRelease = {
  readonly tag_name?: string;
  readonly body?: string | null;
  readonly draft?: boolean;
  readonly published_at?: string | null;
  readonly assets?: ReadonlyArray<{ readonly name?: string }>;
};

async function fetchReleases(repository: string, perPage: number): Promise<GitHubRelease[]> {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/releases?per_page=${perPage}`,
    { headers: { Accept: "application/vnd.github+json", "User-Agent": "t3code-custom-update" } },
  );
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return (await response.json()) as GitHubRelease[];
}

function latestNightly(
  releases: readonly GitHubRelease[],
  requireMacArchive: boolean,
): ReleaseSummary | null {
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
  failedAt: null,
};
let running: RunMode = "build";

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
    if (running === "prepare" && /Prepared v/.test(log)) {
      publish({ ...state, phase: "prepared", step: null, failedAt: null });
    } else if (/Published v|Already up to date/.test(log)) {
      publish({ ...state, phase: "ready", step: null, failedAt: null });
    } else {
      const step = /Conflict with the official version/.test(log) ? "conflict" : null;
      publish({ ...state, phase: "error", step, failedAt: running });
    }
  }, 3000);
}

async function check(): Promise<CustomUpdateState> {
  // A run in flight keeps its phase; after a relaunch it still needs the version and notes.
  const busy = ["preparing", "prepared", "building", "ready"].includes(state.phase);
  if (busy && state.version) return state;
  try {
    const official = latestNightly(await fetchReleases(OFFICIAL_REPOSITORY, 15), true);
    if (!official || compareNightly(official.version, Electron.app.getVersion()) <= 0) {
      publish(IDLE);
      return state;
    }
    // A build of this version may already be waiting on the fork: the normal bubble handles that.
    const fork = forkRepository();
    const forkReleases = fork ? await fetchReleases(fork, 100) : [];
    const mine = latestNightly(forkReleases, false);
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
    const shipped = forkReleases
      .filter((release) => !release.draft)
      .map((release) => release.body ?? "")
      .join("\n");
    const customItems = unreleasedCustomNotes(readCustomNotes(), shipped);
    const releaseNotes = notes.releaseNotes.map((note, index) =>
      index === 0 && customItems.length > 0 ? { ...note, customItems } : note,
    );
    // Sources already prepared for this version (before a relaunch): straight to "Build my version".
    const prepared = readPreparedTag() === `v${official.version}`;
    publish({
      ...notes,
      releaseNotes,
      phase: busy ? state.phase : prepared ? "prepared" : "available",
      version: official.version,
      step: busy ? state.step : null,
      failedAt: null,
    });
  } catch {
    // Offline or rate limited: keep the last state and try again at the next interval.
  }
  return state;
}

function readPreparedTag(): string | null {
  try {
    return NodeFS.readFileSync(NodePath.join(stateDirectory(), "prepared-tag"), "utf8").trim();
  } catch {
    return null;
  }
}

function run(mode: RunMode): CustomUpdateState {
  if (state.phase === "preparing" || state.phase === "building") return state;
  const directory = projectDirectory();
  if (!NodeFS.existsSync(NodePath.join(directory, "scripts", "custom-sync.sh"))) {
    publish({ ...state, phase: "error", step: "missing", failedAt: mode });
    return state;
  }
  const logPath = NodePath.join(stateDirectory(), "last-build.log");
  const log = NodeFS.openSync(logPath, "w");
  const home = NodeOS.homedir();
  const child = NodeChildProcess.spawn("/bin/bash", ["scripts/custom-sync.sh", mode], {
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
    NodeFS.writeFileSync(NodePath.join(stateDirectory(), "build.pid"), `${child.pid} ${mode}`);
    running = mode;
    watchBuild(child.pid);
  }
  publish({
    ...state,
    phase: mode === "prepare" ? "preparing" : "building",
    step: "sync",
    failedAt: null,
  });
  return state;
}

/** Picks up a build that was still running when the app last closed. */
function resumeBuild(): void {
  try {
    const [pidText, mode] = NodeFS.readFileSync(
      NodePath.join(stateDirectory(), "build.pid"),
      "utf8",
    ).split(" ");
    const pid = Number(pidText);
    if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) {
      running = mode === "prepare" ? "prepare" : "build";
      state = {
        ...state,
        phase: running === "prepare" ? "preparing" : "building",
        step: stepFromLog(readLog()),
      };
      watchBuild(pid);
    }
  } catch {
    // No build in flight.
  }
}

export function registerCustomUpdate(): void {
  Electron.ipcMain.handle("custom-update:get", () => state);
  Electron.ipcMain.handle("custom-update:check", () => check());
  Electron.ipcMain.handle("custom-update:prepare", () => run("prepare"));
  Electron.ipcMain.handle("custom-update:build", () => run("build"));
  void Electron.app.whenReady().then(() => {
    resumeBuild();
    setTimeout(() => void check(), CHECK_DELAY_MS);
    setInterval(() => void check(), CHECK_INTERVAL_MS);
  });
}
