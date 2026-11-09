interface ActivitySource {
  subscribe(listener: (active: boolean) => void): () => void;
}

interface SleepBlocker {
  start(type: "prevent-app-suspension"): number;
  stop(id: number): boolean;
}

export function keepAwakeWhileActive(source: ActivitySource, blocker: SleepBlocker): () => void {
  let id: number | undefined;
  const stop = (): void => {
    if (id === undefined) return;
    blocker.stop(id);
    id = undefined;
  };
  const unsubscribe = source.subscribe((active) => {
    if (active && id === undefined) id = blocker.start("prevent-app-suspension");
    else if (!active) stop();
  });
  return () => { unsubscribe(); stop(); };
}
