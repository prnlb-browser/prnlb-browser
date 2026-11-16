import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import type { AppContext } from "./server/context.js";
import type { Config, CrawlProgress } from "./types.js";
import { validateFolderPath } from "./fs-paths.js";
import { fetchTorrent, trackerUrl } from "./scraping/torrent.js";
import { runScript } from "./script-process.js";
import { scanDownloadedFolder } from "../downloaded/service.js";

export interface TorrentRefreshProgress {
  sequence: number;
  phase: string;
  message: string;
  current?: number;
  total?: number;
  captcha?: CrawlProgress["captcha"];
}

export interface TorrentTask {
  id: string;
  topicUrl: string;
  title: string;
  stage: "downloading" | "running" | "refreshing" | "completed" | "failed" | "cancelled";
  startedAt: number;
  finishedAt?: number;
  exitCode?: number | null;
  error?: string;
  output: string;
  downloadedRefresh?: {
    folderPath: string;
    startedAt: number;
    finishedAt?: number;
    events: TorrentRefreshProgress[];
  };
  cancelling?: boolean;
  captcha?: CrawlProgress["captcha"];
}
export function taskActive(task: TorrentTask): boolean { return task.finishedAt === undefined; }

export function normalizeTorrentAction(raw: unknown): NonNullable<Config["torrentAction"]> {
  if (raw === undefined) return { enabled: false, script: "", refreshAfterSuccess: false };
  if (!raw || typeof raw !== "object") throw new Error("Invalid Torrent action settings");
  const value = raw as Record<string, unknown>;
  if (typeof value.enabled !== "boolean" || typeof value.script !== "string" ||
      typeof value.refreshAfterSuccess !== "boolean" || value.script.length > 100_000 || value.script.includes("\0")) {
    throw new Error("Invalid Torrent action settings");
  }
  if (value.enabled && !value.script.trim()) throw new Error("Enter a script before enabling Torrent action");
  return { enabled: value.enabled, script: value.script, refreshAfterSuccess: value.refreshAfterSuccess };
}

interface TaskInput { torrentUrl: string; topicUrl: string; title: string }
interface Dependencies {
  download: typeof fetchTorrent;
  execute: typeof runScript;
  refresh: typeof scanDownloadedFolder;
}

export class TorrentActions {
  private activeScripts = 0;
  private readonly scriptListeners = new Set<(active: boolean) => void>();
  readonly scriptActivity = {
    subscribe: (listener: (active: boolean) => void): (() => void) => {
      this.scriptListeners.add(listener);
      listener(this.activeScripts > 0);
      return () => { this.scriptListeners.delete(listener); };
    },
  };
  private readonly tasks = new Map<string, TorrentTask>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly listeners = new Set<() => void>();
  private notification: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private readonly running = new Set<Promise<void>>();
  constructor(private readonly app: AppContext, private readonly deps: Dependencies = {
    download: fetchTorrent, execute: runScript, refresh: scanDownloadedFolder,
  }) {}

  private scriptStarted(): () => void {
    this.activeScripts++;
    if (this.activeScripts === 1) for (const listener of this.scriptListeners) listener(true);
    return () => {
      this.activeScripts--;
      if (this.activeScripts === 0) for (const listener of this.scriptListeners) listener(false);
    };
  }

  list(): TorrentTask[] { return [...this.tasks.values()].reverse().map((task) => ({ ...task })); }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed(): void {
    if (this.closed || this.notification) return;
    this.notification = setTimeout(() => {
      this.notification = undefined;
      for (const listener of this.listeners) listener();
    }, 100);
    this.notification.unref();
  }
  start(raw: unknown): TorrentTask {
    if (this.closed) throw new Error("App is closing");
    const config = structuredClone(this.app.loadConfig());
    const settings = normalizeTorrentAction(config.torrentAction);
    if (!settings.enabled) throw new Error("Torrent action is disabled");
    if (!raw || typeof raw !== "object") throw new Error("Invalid task");
    const input = raw as Record<string, unknown>;
    const torrentUrl = trackerUrl(input.torrentUrl, "torrent");
    const topicUrl = trackerUrl(input.topicUrl, "topic");
    if (new URL(torrentUrl).search !== new URL(topicUrl).search) throw new Error("Torrent and topic do not match");
    const existing = [...this.tasks.values()].find((task) => task.topicUrl === topicUrl && taskActive(task));
    if (existing) return { ...existing };
    if (this.tasks.size >= 50) throw new Error("Dismiss completed Torrent tasks before starting more");
    const folder = validateFolderPath(config.downloadedFolder);
    if (!folder.ok) throw new Error(`Select a valid Downloaded folder first: ${folder.reason}`);
    config.downloadedFolder = folder.absolutePath;
    const title = typeof input.title === "string" ? input.title.slice(0, 1000) : topicUrl;
    const task: TorrentTask = { id: randomUUID(), topicUrl, title, stage: "downloading", startedAt: Date.now(), output: "" };
    const controller = new AbortController();
    this.tasks.set(task.id, task);
    this.controllers.set(task.id, controller);
    this.changed();
    const running = this.run(task, { torrentUrl, topicUrl, title }, config, controller.signal);
    this.running.add(running);
    void running.finally(() => this.running.delete(running));
    return { ...task };
  }
  cancel(id: string): boolean {
    const task = this.tasks.get(id);
    if (!task || !taskActive(task)) return false;
    task.cancelling = true;
    this.controllers.get(id)?.abort();
    this.changed();
    return true;
  }
  dismiss(id: string): boolean {
    const task = this.tasks.get(id);
    if (!task || taskActive(task)) return false;
    this.tasks.delete(id); this.changed(); return true;
  }
  async close(): Promise<void> {
    this.closed = true;
    if (this.notification) clearTimeout(this.notification);
    for (const controller of this.controllers.values()) controller.abort();
    this.listeners.clear();
    await Promise.allSettled(this.running);
  }
  private async run(task: TorrentTask, input: TaskInput, config: Config, signal: AbortSignal): Promise<void> {
    let directory: string | undefined;
    const append = (text: string) => {
      const bytes = Buffer.from(task.output + text);
      task.output = bytes.subarray(Math.max(0, bytes.length - 65_536)).toString("utf8");
      this.changed();
    };
    const progress = (event: CrawlProgress) => {
      if (signal.aborted) return;
      if (event.captcha) task.captcha = event.captcha;
      append(`${event.message}\n`);
    };
    try {
      directory = await mkdtemp(path.join(tmpdir(), "prnlb-torrent-"));
      signal.throwIfAborted();
      const data = await this.deps.download(input.torrentUrl, config, signal, progress);
      task.captcha = undefined;
      signal.throwIfAborted();
      const torrent = path.join(directory, "download.torrent");
      const script = path.join(directory, process.platform === "win32" ? "action.ps1" : "action.sh");
      await writeFile(torrent, data, { mode: 0o600 });
      await writeFile(script, (process.platform === "win32" ? '\uFEFF$ErrorActionPreference = "Stop"\n' : "") + config.torrentAction!.script, { mode: 0o600 });
      signal.throwIfAborted();
      task.stage = "running"; this.changed();
      const scriptStopped = this.scriptStarted();
      try {
        task.exitCode = await this.deps.execute(script, { ...process.env, TORRENT_FILE: torrent,
          DOWNLOADED_FOLDER: config.downloadedFolder!, TOPIC_URL: input.topicUrl, TOPIC_TITLE: input.title }, directory, signal, append);
      } finally {
        scriptStopped();
      }
      signal.throwIfAborted();
      if (task.exitCode !== 0) throw new Error(`Script failed (exit code ${task.exitCode ?? "signal"})`);
      if (config.torrentAction!.refreshAfterSuccess) {
        task.stage = "refreshing"; this.changed();
        const refresh = { folderPath: config.downloadedFolder!, startedAt: Date.now(),
          events: [] as TorrentRefreshProgress[], finishedAt: undefined as number | undefined };
        task.downloadedRefresh = refresh;
        let sequence = 0;
        const refreshProgress = (event: unknown) => {
          if (signal.aborted || !event || typeof event !== "object") return;
          const value = event as Record<string, unknown>;
          if (typeof value.phase !== "string" || typeof value.message !== "string") return;
          const entry: TorrentRefreshProgress = { sequence: ++sequence, phase: value.phase, message: value.message };
          if (typeof value.current === "number") entry.current = value.current;
          if (typeof value.total === "number") entry.total = value.total;
          if (value.captcha && typeof value.captcha === "object" && "captchaId" in value.captcha &&
              "imageBase64" in value.captcha && typeof value.captcha.captchaId === "string" && typeof value.captcha.imageBase64 === "string") {
            entry.captcha = { captchaId: value.captcha.captchaId, imageBase64: value.captcha.imageBase64 };
          }
          // Preserve progress across throttled task snapshots and renderer reconnects.
          // Items are fetched through the Downloaded API to preserve active filters.
          refresh.events.push(entry);
          if (refresh.events.length > 200) refresh.events.shift();
          if (entry.captcha) task.captcha = entry.captcha;
          append(`${entry.message}\n`);
        };
        try {
          await this.deps.refresh(this.app, config.downloadedFolder!, false, refreshProgress, signal);
        } catch (error) {
          if (signal.aborted) throw error;
          const message = `Script succeeded; refresh failed: ${error instanceof Error ? error.message : String(error)}`;
          refreshProgress({ phase: "error", message });
          throw new Error(message);
        } finally {
          refresh.finishedAt = Date.now();
        }
      }
      signal.throwIfAborted();
      task.stage = "completed";
    } catch (error) {
      task.stage = signal.aborted ? "cancelled" : "failed";
      if (!signal.aborted) task.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (directory) {
        try { await rm(directory, { recursive: true, force: true }); }
        catch (error) { append(`Temporary file cleanup failed: ${String(error)}\n`); }
      }
      task.captcha = undefined;
      task.finishedAt = Date.now();
      task.cancelling = false;
      this.controllers.delete(task.id);
      this.changed();
    }
  }
}
