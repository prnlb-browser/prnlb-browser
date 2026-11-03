import { spawn } from "node:child_process";

export function runScript(file: string, env: NodeJS.ProcessEnv, cwd: string, signal: AbortSignal,
  output: (text: string) => void): Promise<number | null> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const child = spawn(windows ? "powershell.exe" : "/bin/bash",
      windows ? ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file] : [file],
      { cwd, env, detached: !windows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let killPromise: Promise<void> | undefined;
    const cancel = () => {
      if (!child.pid || killPromise) return;
      if (windows) {
        killPromise = new Promise<void>((done) => {
          const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
          killer.on("error", (error) => { output(`Unable to stop process tree: ${error.message}\n`); child.kill(); done(); });
          killer.on("close", (code) => { if (code !== 0) child.kill(); done(); });
        });
      } else {
        try { process.kill(-child.pid, "SIGKILL"); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH") output(`Unable to stop process tree: ${String(error)}\n`);
        }
      }
    };
    signal.addEventListener("abort", cancel, { once: true });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (data: string) => output(data));
    child.stderr.on("data", (data: string) => output(`[stderr] ${data}`));
    let finished = false;
    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      if (drainTimer) clearTimeout(drainTimer);
      signal.removeEventListener("abort", cancel);
      child.stdout.destroy();
      child.stderr.destroy();
      void Promise.resolve(killPromise).then(() => resolve(code));
    };
    child.on("error", (error) => { signal.removeEventListener("abort", cancel); reject(error); });
    child.on("close", finish);
    child.on("exit", (code) => {
      // Allow pending output to drain, but do not wait for a background consumer
      // that inherited the pipes after the script itself has already exited.
      if (!finished) drainTimer = setTimeout(() => finish(code), 50);
    });
    if (signal.aborted) cancel();
  });
}
