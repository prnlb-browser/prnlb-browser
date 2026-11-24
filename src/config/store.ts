import * as fs from "node:fs";
import * as path from "node:path";
import type { Config } from "../core/types.js";

export function getDefaultConfig(): Config {
  return {
    credentials: { username: "", password: "" },
    forums: [],
    pagesToScan: 2,
    headless: true,
    delay: { min: 2000, max: 5000 },
    dbPath: "data.db",
    downloadedFolder: "",
    downloadedDeletion: "trash",
    actressGrouped: false,
    actressSort: "name",
    torrentAction: { enabled: false, script: "", refreshAfterSuccess: false },
    screenshotCache: { maxSizeMB: 200 },
    packScreenshotMatching: "html",
    screenTime: { enabled: true },
    duplicateHiding: { enabled: true, preferredQuality: "1080p" },
    mcp: { enabled: false, port: 3002 },
    lanSharing: { enabled: false, port: 3001, username: "share", accessKey: "" },
  };
}

export class ConfigStore {
  constructor(private readonly userDataDir: string) {}

  get path(): string {
    return path.join(this.userDataDir, "config.json");
  }

  load(): Config {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.path, "utf-8")) as Partial<Config> & { ai?: unknown };
      // Backfill `screenshotCache` for configs saved before that field existed.
      const defaultConfig = getDefaultConfig();
      const { ai: _legacyAi, ...configWithoutAi } = parsed;
      return {
        ...configWithoutAi,
        downloadedDeletion: parsed.downloadedDeletion === "permanent" ? "permanent" : "trash",
        packScreenshotMatching: parsed.packScreenshotMatching === "ocr" ? "ocr" : "html",
        actressGrouped: parsed.actressGrouped ?? defaultConfig.actressGrouped,
        actressSort: parsed.actressSort === "favorites" || parsed.actressSort === "downloaded" || parsed.actressSort === "results"
          ? parsed.actressSort : "name",
        screenshotCache: { ...defaultConfig.screenshotCache, ...parsed.screenshotCache },
        screenTime: { ...defaultConfig.screenTime, ...parsed.screenTime },
        duplicateHiding: { ...defaultConfig.duplicateHiding, ...parsed.duplicateHiding },
        mcp: { ...defaultConfig.mcp, ...parsed.mcp },
        torrentAction: { ...defaultConfig.torrentAction!, ...parsed.torrentAction },
        lanSharing: { ...defaultConfig.lanSharing!, ...parsed.lanSharing },
      } as Config;
    } catch {
      return getDefaultConfig();
    }
  }

  save(config: Config): void {
    const cleanConfig = { ...config } as Config & { ai?: unknown };
    delete cleanConfig.ai;
    fs.writeFileSync(this.path, JSON.stringify(cleanConfig, null, 2), "utf-8");
  }
}
