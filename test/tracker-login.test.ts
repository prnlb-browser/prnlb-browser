import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Page } from "playwright-core";
import { getDefaultConfig } from "../src/config/store.js";
import { loginToTracker, isTrackerLoggedIn } from "../src/core/scraping/login.js";
import { ensureLoggedIn } from "../src/core/scraping/session.js";
import { handleCaptchaIfPresent, submitCaptchaCode } from "../src/core/captcha-handler.js";

const config = getDefaultConfig();
config.credentials = { username: "fixture-user", password: "fixture-password" };

// Model the live page's two login forms and dynamic cap_code_<hash> field.
function fixture(options: { captcha?: boolean; accept?: boolean; blocked?: boolean; trackerOnly?: boolean } = {}) {
  const state = {
    captcha: options.captcha ?? true, authenticated: false, closed: false, decoded: false,
    username: "", password: "", code: "", pageUrl: "https://pornolab.net/forum/login.php",
    submissions: [] as { username: string; password: string; code: string }[], navigations: 0,
  };
  const events = new EventEmitter();
  class Locator {
    constructor(readonly kind: string) {}
    first() { return this; }
    last() { return this; }
    filter() { return new Locator(state.captcha ? "form" : "empty"); }
    locator(selector: string) {
      if (this.kind === "empty") return new Locator("empty");
      if (selector === 'input[name="login_username"]') return new Locator("username");
      if (selector === 'input[name="login_password"]') return new Locator("password");
      if (selector.includes('img[src*="captcha"]')) return new Locator(state.captcha ? "image" : "empty");
      if (selector.includes('input[name^="cap_code_"]')) return new Locator("code");
      if (selector.includes('input[type="submit"]')) return new Locator("submit");
      throw new Error(`Unexpected form selector ${selector}`);
    }
    async count() { return this.kind === "empty" || options.blocked || state.authenticated && this.kind === "form" ? 0 : 1; }
    async fill(value: string) {
      if (this.kind === "username") state.username = value;
      else if (this.kind === "password") state.password = value;
      else if (this.kind === "code") state.code = value;
      else assert.fail(`Unexpected field ${this.kind}`);
    }
    async evaluate() { state.decoded = true; }
    async screenshot() { assert.equal(state.decoded, true, "decode the image before capturing it"); return Buffer.from("fixture-image"); }
    async click() {
      state.submissions.push({ username: state.username, password: state.password, code: state.code });
      state.authenticated = options.accept !== false && state.username === config.credentials.username &&
        state.password === config.credentials.password && (!state.captcha || state.code === "ABCDE");
      if (state.authenticated && options.trackerOnly) state.pageUrl = "https://pornolab.net/forum/tracker.php";
      state.decoded = false;
      state.username = ""; state.password = ""; state.code = "";
    }
  }
  const page = Object.assign(events, {
    async goto() { state.navigations++; }, url: () => state.pageUrl, isClosed: () => state.closed,
    close() { state.closed = true; events.emit("close"); },
    waitForNavigation: async () => {},
    locator(selector: string) {
      if (selector === 'a[href*="logout"]') return new Locator(state.authenticated && !options.trackerOnly ? "logout" : "empty");
      if (selector === 'form#tr-form:has(select#fs-main):has(input#title-search)') return new Locator(state.authenticated ? "tracker" : "empty");
      if (selector === 'input[name="login_username"], input[name="login_password"]') return new Locator(state.authenticated ? "empty" : "login-fields");
      if (selector === "form") return new Locator("forms");
      if (selector.startsWith("form:has")) return new Locator("form");
      if (selector.startsWith("img")) return new Locator("image");
      throw new Error(`Unexpected page selector ${selector}`);
    },
  }) as unknown as Page;
  return { page, state };
}

test("initial CAPTCHA submits credentials and dynamically named answer together", async () => {
  const { page, state } = fixture();
  let challenges = 0;
  await loginToTracker(page, config, (progress) => {
    if (!progress.captcha) return;
    challenges++;
    assert.equal(state.username, config.credentials.username);
    assert.equal(state.password, config.credentials.password);
    // Also verifies registration occurs before notification to a synchronous consumer.
    assert.equal(submitCaptchaCode(progress.captcha.captchaId, "ABCDE"), true);
    assert.equal(submitCaptchaCode(progress.captcha.captchaId, "ABCDE"), false);
  });
  assert.equal(challenges, 1);
  assert.deepEqual(state.submissions, [{ ...config.credentials, code: "ABCDE" }]);
  assert.equal(state.authenticated, true);
});

test("retry refills credentials and creates a fresh challenge after a rejected answer", async () => {
  const { page, state } = fixture();
  const ids: string[] = [];
  await loginToTracker(page, config, (progress) => {
    if (!progress.captcha) return;
    ids.push(progress.captcha.captchaId);
    submitCaptchaCode(progress.captcha.captchaId, ids.length === 1 ? "WRONG" : "ABCDE");
  });
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  assert.ok(state.submissions.every((submission) => submission.password === config.credentials.password));
});

test("ordinary login still submits credentials without waiting for a CAPTCHA", async () => {
  const { page, state } = fixture({ captcha: false });
  await loginToTracker(page, config, (progress) => assert.notEqual(progress.phase, "captchaNeeded"));
  assert.equal(state.submissions.length, 1);
  assert.equal(state.authenticated, true);
});

test("a missing login form or index redirect is not proof of authentication", async () => {
  const { page, state } = fixture({ captcha: false, blocked: true });
  state.pageUrl = "https://pornolab.net/forum/index.php";
  assert.equal(await isTrackerLoggedIn(page), false);
  await assert.rejects(loginToTracker(page, config), /Login form fields not found/);
});

test("rejected credentials stop after bounded attempts", async () => {
  const { page, state } = fixture({ captcha: false, accept: false });
  await assert.rejects(loginToTracker(page, config), /maximum attempts/);
  assert.equal(state.submissions.length, 5);
});

test("closing a challenge page expires the pending answer and releases the waiter", async () => {
  const { page } = fixture();
  let id = "";
  await assert.rejects(handleCaptchaIfPresent(page, (captcha) => {
    id = captcha.captchaId;
    void page.close();
  }), /Captcha cancelled/);
  assert.equal(submitCaptchaCode(id, "ABCDE"), false);
});

test("successful captcha redirect to tracker works without a logout href", async () => {
  const { page, state } = fixture({ trackerOnly: true });
  const messages: string[] = [];
  await loginToTracker(page, config, (progress) => {
    messages.push(progress.message);
    if (progress.captcha) submitCaptchaCode(progress.captcha.captchaId, "ABCDE");
  });
  assert.equal(state.pageUrl, "https://pornolab.net/forum/tracker.php");
  assert.equal(state.submissions.length, 1);
  assert.equal(await isTrackerLoggedIn(page), true);
  assert.equal(messages.at(-1), "Login successful!");
  assert.ok(!messages.some((message) => message.includes("retrying")));
});

test("an existing authenticated tracker session is reused without another captcha", async () => {
  const { page, state } = fixture({ trackerOnly: true });
  state.authenticated = true;
  state.pageUrl = "https://pornolab.net/forum/tracker.php";
  await loginToTracker(page, config, (progress) => assert.notEqual(progress.phase, "captchaNeeded"));
  assert.equal(state.submissions.length, 0);
});

test("a tracker URL without the authenticated search form is not a successful login", async () => {
  const { page, state } = fixture({ blocked: true, trackerOnly: true });
  state.pageUrl = "https://pornolab.net/forum/tracker.php";
  assert.equal(await isTrackerLoggedIn(page), false);
});

test("concurrent shared-context requests use one login challenge", async () => {
  const owner = fixture();
  const waiter = fixture();
  let answer!: () => void;
  let asked!: () => void;
  const challengeReady = new Promise<void>((resolve) => { asked = resolve; });
  const first = ensureLoggedIn(owner.page, config, (progress) => {
    if (progress.captcha) { const id = progress.captcha.captchaId; answer = () => { submitCaptchaCode(id, "ABCDE"); }; asked(); }
  });
  await challengeReady;
  const second = ensureLoggedIn(waiter.page, config, (progress) => assert.notEqual(progress.phase, "captchaNeeded"));
  answer();
  await Promise.all([first, second]);
  assert.equal(owner.state.submissions.length, 1);
  assert.equal(waiter.state.navigations, 0);
});
