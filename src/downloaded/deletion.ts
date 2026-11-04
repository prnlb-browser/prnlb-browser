import * as fs from "node:fs/promises";
import type { AppContext } from "../core/server/context.js";

export async function deleteDownloadedPath(app: AppContext, filePath: string, isPack = false): Promise<void> {
  if (app.loadConfig().downloadedDeletion !== "permanent") {
    await app.moveToTrash(filePath);
    return;
  }
  if (isPack) await fs.rm(filePath, { recursive: true });
  else await fs.unlink(filePath);
}
