import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function setup() {
  const element = () => ({ hidden: true, value: "", textContent: "", disabled: false, src: "", style: {}, focus() {}, addEventListener() {} });
  const elements = { captchaModal: element(), captchaModalClose: element(), captchaImage: element(), captchaCodeInput: element(), captchaStatus: element(), captchaSubmit: element() };
  const timers = new Map<number, () => void>();
  const requests: { captchaId: string; code: string }[] = [];
  let nextTimer = 0;
  let finish: ((value: unknown) => void) | undefined;
  const context = vm.createContext({ ...elements, t: (text: string) => text,
    setTimeout(callback: () => void) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(id: number) { timers.delete(id); },
    fetch: async (_url: string, options: { body: string }) => {
      requests.push(JSON.parse(options.body));
      return await new Promise((resolve) => { finish = resolve; });
    },
  });
  const source = readFileSync("src/core/ui/bootstrap.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("let captchaActiveId ="), source.indexOf("// --- Tabs ---")), context);
  return { ...elements, requests,
    show(id: string) { context.id = id; vm.runInContext('showCaptchaModal("image-" + id, id)', context); },
    close() { vm.runInContext("closeCaptchaModal()", context); },
    submit() { return vm.runInContext("submitCaptchaCode()", context) as Promise<void>; },
    answer(success = true) { finish!({ json: async () => ({ success }) }); },
    flushTimers() { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach((callback) => callback()); },
  };
}

test("new CAPTCHA is queued and remains visible after the previous submission closes", async () => {
  const ui = setup();
  ui.show("first"); ui.captchaCodeInput.value = "answer";
  const submission = ui.submit();
  ui.show("second");
  assert.equal(ui.captchaImage.src, "image-first");
  ui.answer(); await submission; ui.flushTimers();
  assert.equal(ui.captchaModal.hidden, false);
  assert.equal(ui.captchaImage.src, "image-second");
  assert.equal(ui.captchaSubmit.disabled, false);
  assert.deepEqual(ui.requests, [{ captchaId: "first", code: "answer" }]);
});

test("a late submission response cannot close or disable a newer CAPTCHA", async () => {
  const ui = setup();
  ui.show("first"); ui.captchaCodeInput.value = "answer";
  const submission = ui.submit();
  ui.close(); ui.show("second");
  ui.answer(); await submission; ui.flushTimers();
  assert.equal(ui.captchaModal.hidden, false);
  assert.equal(ui.captchaImage.src, "image-second");
  assert.equal(ui.captchaSubmit.disabled, false);
});

test("duplicate notifications preserve typed input and accepted answers cannot be submitted twice", async () => {
  const ui = setup();
  ui.show("first"); ui.captchaCodeInput.value = "answer"; ui.show("first");
  assert.equal(ui.captchaCodeInput.value, "answer");
  const submission = ui.submit();
  await ui.submit();
  assert.equal(ui.requests.length, 1);
  ui.answer(); await submission; await ui.submit();
  assert.equal(ui.requests.length, 1);
});
