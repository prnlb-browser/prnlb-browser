import type { Page } from "playwright-core";
import type { Config, CrawlProgress } from "../types.js";
import { findLoginForm, handleCaptchaIfPresent, submitLoginForm } from "../captcha-handler.js";

export async function isTrackerLoggedIn(page: Page): Promise<boolean> {
  if (await page.locator('a[href*="logout"]').count() > 0) return true;
  // The tracker may render logout through JavaScript rather than an href.
  // Its authenticated search form is a stronger signal than the redirect URL
  // alone, which could also be an error page.
  const url = new URL(page.url());
  if (url.hostname !== "pornolab.net" || url.pathname !== "/forum/tracker.php") return false;
  const tracker = page.locator('form#tr-form:has(select#fs-main):has(input#title-search)');
  const loginFields = page.locator('input[name="login_username"], input[name="login_password"]');
  return await tracker.count() > 0 && await loginFields.count() === 0;
}

export async function loginToTracker(
  page: Page, config: Config, onProgress: (progress: CrawlProgress) => void = () => {},
): Promise<void> {
  if (!config.credentials.username.trim() || !config.credentials.password) {
    throw new Error("Configure tracker username and password before logging in");
  }
  onProgress({ phase: "login", message: "Opening tracker login..." });
  await page.goto("https://pornolab.net/forum/tracker.php", { waitUntil: "domcontentloaded", timeout: 30_000 });
  for (let attempt = 1; attempt <= 5; attempt++) {
    if (await isTrackerLoggedIn(page)) {
      onProgress({ phase: "login", message: "Login successful!" });
      return;
    }
    const form = await findLoginForm(page);
    if (await form.count() === 0) throw new Error(`Login form fields not found on ${page.url()}`);
    // The tracker can request a captcha on the very first page. Credentials must
    // accompany that answer too; a captcha is not a separate authentication step.
    for (const [name, value] of [["login_username", config.credentials.username], ["login_password", config.credentials.password]]) {
      const field = form.locator(`input[name="${name}"]`);
      if (await field.count()) await field.fill(value);
    }
    const captchaHandled = await handleCaptchaIfPresent(page, (captcha) => onProgress({
      phase: "captchaNeeded", message: "CAPTCHA required — please enter the code from the image", captcha,
    }));
    if (!captchaHandled) {
      onProgress({ phase: "login", message: `Submitting credentials (attempt ${attempt})...` });
      await submitLoginForm(page, form);
    }
    if (await isTrackerLoggedIn(page)) {
      onProgress({ phase: "login", message: "Login successful!" });
      return;
    }
    if (attempt < 5) onProgress({ phase: "login", message: `Login attempt ${attempt} was not accepted; retrying...` });
  }
  throw new Error("Login failed after maximum attempts — check credentials and captcha");
}
