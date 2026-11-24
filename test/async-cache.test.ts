import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncCache } from "../src/core/async-cache.js";
import { DataEvents } from "../src/core/data-events.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

test("cache shares concurrent loads and reuses a completed value", async () => {
  const cache = new AsyncCache<number>();
  let calls = 0;
  const load = async () => ++calls;
  assert.deepEqual(await Promise.all([cache.get(load), cache.get(load)]), [1, 1]);
  assert.equal(await cache.get(load), 1);
  assert.equal(calls, 1);
});

test("invalidation discards an old in-flight response for every caller", async () => {
  const cache = new AsyncCache<number>();
  const old = deferred<number>();
  const request = cache.get(() => old.promise);
  await Promise.resolve();
  cache.invalidate();
  const latest = cache.get(async () => 2);
  old.resolve(1);
  assert.deepEqual(await Promise.all([request, latest]), [2, 2]);
});

test("failed loads can retry, and consumers can unsubscribe from domain events", async () => {
  const cache = new AsyncCache<number>();
  await assert.rejects(cache.get(async () => { throw new Error("offline"); }), /offline/);
  assert.equal(await cache.get(async () => 3), 3);
  const events = new DataEvents();
  const unsubscribe = events.subscribe(() => cache.invalidate());
  events.changed("results");
  assert.equal(await cache.get(async () => 4), 4);
  unsubscribe();
  events.changed("downloaded");
  assert.equal(await cache.get(async () => 5), 4);
});


test("concurrent failed callers share one failure and only the next request retries", async () => {
  const cache = new AsyncCache<number>();
  let calls = 0;
  const fail = async () => { ++calls; throw new Error("offline"); };
  const results = await Promise.allSettled([cache.get(fail), cache.get(fail)]);
  assert.deepEqual(results.map((result) => result.status), ["rejected", "rejected"]);
  assert.equal(calls, 1);
  assert.equal(await cache.get(async () => 7), 7);
});
