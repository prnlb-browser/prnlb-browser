import { test } from "node:test";
import assert from "node:assert/strict";
import { SharingActivity } from "../src/downloaded/sharing-activity.js";
import { keepAwakeWhileActive } from "../src/core/power-save.js";

test("sleep blocker follows multiple clients, expiry, transfers, and shutdown", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const activity = new SharingActivity();
  const calls: string[] = [];
  const dispose = keepAwakeWhileActive(activity, {
    start(type) { calls.push(type); return 0; },
    stop(id) { calls.push(`stop:${id}`); return true; },
  });
  assert.deepEqual(calls, []);
  activity.heartbeat("one");
  activity.heartbeat("two");
  activity.leave("one");
  t.mock.timers.tick(60_000);
  activity.heartbeat("two");
  t.mock.timers.tick(60_000);
  assert.deepEqual(calls, ["prevent-app-suspension"]);
  const endTransfer = activity.transfer();
  t.mock.timers.tick(30_000);
  assert.deepEqual(calls, ["prevent-app-suspension"]);
  endTransfer();
  endTransfer();
  assert.deepEqual(calls, ["prevent-app-suspension", "stop:0"]);
  activity.heartbeat("three");
  activity.clear();
  assert.equal(calls.at(-1), "stop:0");
  activity.heartbeat("four");
  dispose();
  assert.equal(calls.at(-1), "stop:0");
  const count = calls.length;
  activity.clear();
  activity.heartbeat("five");
  assert.equal(calls.length, count);
  activity.clear();
});

test("last client leaving releases immediately and expiry releases a lost client", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const activity = new SharingActivity();
  const states: boolean[] = [];
  activity.subscribe(active => states.push(active));
  activity.heartbeat("one");
  activity.leave("one");
  activity.heartbeat("two");
  t.mock.timers.tick(90_000);
  assert.deepEqual(states, [false, true, false, true, false]);
});
