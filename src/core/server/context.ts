import { DataEvents } from "../data-events.js";
import { ActressCountService } from "../../actresses/counts.js";
import { TorrentActions } from "../torrent-action.js";
import * as path from "node:path";
import type { CrawlProgress, ItemRef, NavigateDestination, TopicData } from "../types.js";
import { ConfigStore } from "../../config/store.js";
import { createTopicStore, type TopicStore } from "../../results/store.js";
import { createDownloadedStore, type DownloadedStore } from "../../downloaded/store.js";
import { createActressStore, type ActressStore } from "../../actresses/store.js";
import { UsageStore } from "../usage.js";

import { McpListener } from "../mcp/listener.js";
import { DownloadedSharing } from "../../downloaded/lan-server.js";

export interface CrawlState {
  isRunning: boolean;
  lastProgress: CrawlProgress | null;
  lastResults: TopicData[] | null;
  listeners: Set<(progress: CrawlProgress) => void>;
}

export class AppContext {
  readonly dataEvents = new DataEvents();
  readonly actressCounts = new ActressCountService(this);
  readonly torrentActions = new TorrentActions(this);
  readonly downloadedScanControllers = new Set<AbortController>();
  downloadedScanQueue: Promise<void> = Promise.resolve();
  readonly mcp = new McpListener(this);
  readonly sharing = new DownloadedSharing(this);
  readonly configStore: ConfigStore;
  private readonly usageStore: UsageStore;
  readonly crawl: CrawlState = {
    isRunning: false,
    lastProgress: null,
    lastResults: null,
    listeners: new Set(),
  };

  private currentConfig = null as ReturnType<ConfigStore["load"]> | null;
  private windowActive = false;
  private topicStore: TopicStore | null = null;
  private downloadedStore: DownloadedStore | null = null;
  private actressStore: ActressStore | null = null;
  private navigator: ((item: ItemRef, destination: NavigateDestination) => Promise<void>) | null = null;

  constructor(
    readonly staticDir: string,
    readonly userDataDir: string,
    private readonly trashItem?: (filePath: string) => Promise<void>,
  ) {
    this.configStore = new ConfigStore(userDataDir);
    this.usageStore = new UsageStore(userDataDir);
  }

  async moveToTrash(filePath: string): Promise<void> {
    if (!this.trashItem) throw new Error("Trash / Recycle Bin is only available in the Electron app");
    await this.trashItem(path.resolve(filePath));
  }

  getUsageStore(): UsageStore {
    return this.usageStore;
  }

  setWindowActive(active: boolean): void {
    this.windowActive = active;
    this.usageStore.setActive(active && (this.loadConfig().screenTime?.enabled ?? true));
  }

  loadConfig(): ReturnType<ConfigStore["load"]> {
    this.currentConfig ??= this.configStore.load();
    return this.currentConfig;
  }

  saveConfig(config: ReturnType<ConfigStore["load"]>): void {
    this.configStore.save(config);
    this.currentConfig = config;
    this.usageStore.setActive(this.windowActive && (config.screenTime?.enabled ?? true));
  }

  getTopicStore(): TopicStore {
    if (!this.topicStore) {
      const config = this.loadConfig();
      const dbPath = path.isAbsolute(config.dbPath) ? config.dbPath : path.join(this.userDataDir, config.dbPath);
      this.topicStore = createTopicStore(dbPath, () => this.dataEvents.changed("results"));
    }
    return this.topicStore;
  }

  getDownloadedStore(): DownloadedStore {
    if (!this.downloadedStore) {
      const config = this.loadConfig();
      const dbPath = path.isAbsolute(config.dbPath) ? config.dbPath : path.join(this.userDataDir, config.dbPath);
      this.downloadedStore = createDownloadedStore(dbPath, () => this.dataEvents.changed("downloaded"));
    }
    return this.downloadedStore;
  }

  getActressStore(): ActressStore {
    if (!this.actressStore) {
      const config = this.loadConfig();
      const dbPath = path.isAbsolute(config.dbPath) ? config.dbPath : path.join(this.userDataDir, config.dbPath);
      this.actressStore = createActressStore(dbPath, () => this.dataEvents.changed("actresses"));
    }
    return this.actressStore;
  }

  emitCrawlProgress(progress: CrawlProgress): void {
    this.crawl.lastProgress = progress;
    for (const listener of this.crawl.listeners) listener(progress);
  }

  setNavigator(navigator: (item: ItemRef, destination: NavigateDestination) => Promise<void>): void {
    this.navigator = navigator;
  }

  async navigateToItem(item: ItemRef, destination: NavigateDestination): Promise<void> {
    if (!this.navigator) throw new Error("Electron navigation is not available");
    await this.navigator(item, destination);
  }
}
