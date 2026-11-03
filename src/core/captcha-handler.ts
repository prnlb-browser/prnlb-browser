import type { Locator, Page } from "playwright-core";
import { randomUUID } from "node:crypto";
import type { CaptchaInfo } from "./types.js";

const captchaImageSelector = 'img[src*="captcha"], img[src*="capcha"]';

export async function findLoginForm(page: Page): Promise<Locator> {
  const captchaForm = page.locator("form").filter({ has: page.locator(captchaImageSelector) }).last();
  if (await captchaForm.count()) return captchaForm;
  return page.locator('form:has(input[name="login_username"]):has(input[name="login_password"])').last();
}

export async function submitLoginForm(page: Page, form: Locator): Promise<void> {
  const button = form.locator('input[type="submit"], button[type="submit"], button:not([type])').first();
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 30_000 }),
    await button.count() ? button.click() : form.locator("input").last().press("Enter"),
  ]);
}

// --- Pending captcha challenges ---

interface PendingCaptcha {
  info: CaptchaInfo;
  resolve: (code: string) => void;
}

const pendingCaptchas = new Map<string, PendingCaptcha>();

export function submitCaptchaCode(captchaId: string, code: string): boolean {
  const pending = pendingCaptchas.get(captchaId);
  if (!pending) return false;
  pending.resolve(code);
  pendingCaptchas.delete(captchaId);
  return true;
}

// --- Detect and handle captcha on login page ---

/**
 * After a login form submission, checks if a captcha page appeared.
 * If so, takes a screenshot of the captcha image element,
 * sends it to the frontend as base64, waits for the user to
 * submit the code, then fills it in and submits.
 *
 * Returns true when a captcha form was submitted, false when none is present.
 * Throws if the challenge cannot be completed.
 */
export async function handleCaptchaIfPresent(
  page: Page,
  onCaptcha: (info: CaptchaInfo) => void,
): Promise<boolean> {
  // Check for captcha image on the current page
  const form = await findLoginForm(page);
  const captchaImg = form.locator(captchaImageSelector);
  if ((await captchaImg.count()) === 0) {
    return false; // Caller still needs to submit the ordinary login form
  }

  // Take a screenshot of the captcha image element — this avoids
  // cookie/session issues with the external image URL
  await captchaImg.first().evaluate(async (image) => {
    if (!(image instanceof HTMLImageElement)) throw new Error("Captcha image element not found");
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Captcha image failed to load");
  });
  const screenshotBuf = await captchaImg.first().screenshot();
  const imageBase64 = `data:image/png;base64,${screenshotBuf.toString("base64")}`;

  const captchaId = randomUUID();

  // Wait for user to submit code (up to 5 minutes)
  const code = await new Promise<string>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      page.off("close", closed);
      pendingCaptchas.delete(captchaId);
    };
    const closed = () => { cleanup(); reject(new Error("Captcha cancelled")); };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Captcha code not entered within 5 minutes — timed out"));
    }, 5 * 60 * 1000);
    page.once("close", closed);
    if (page.isClosed()) { closed(); return; }

    pendingCaptchas.set(captchaId, {
      info: { imageBase64, captchaId },
      resolve: (c) => {
        cleanup();
        resolve(c);
      },
    });
    // Register first: a synchronous consumer may submit the answer immediately.
    try { onCaptcha({ imageBase64, captchaId }); }
    catch (error) { cleanup(); reject(error); }
  });

  // The live tracker uses a dynamic name, e.g. cap_code_<challenge hash>.
  const codeInput = form.locator(
    'input[name="cap_code"], input[name^="cap_code_"], input[name="confirm_code"], input[name="code"], input[name="captcha_code"], input[name^="captcha_code_"]',
  ).first();
  if (await codeInput.count() === 0) throw new Error("Captcha answer field not found in login form");
  await codeInput.fill(code);
  await submitLoginForm(page, form);
  return true;
}
