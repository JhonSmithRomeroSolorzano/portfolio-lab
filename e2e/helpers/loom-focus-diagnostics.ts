import type { Page, TestInfo } from "@playwright/test";

type FocusSample = {
  event: string;
  key: string;
  target: string;
  active: string | null;
  top: number;
  bottom: number;
  scrollY: number;
  viewportHeight: number;
  documentFocused: boolean;
  visibility: DocumentVisibilityState;
  disabled: string | null;
};

type ProbeWindow = Window & { loomFocusSamples?: FocusSample[] };

/** Bounded input-time evidence; never scroll, focus, wait, or alter an event. */
export async function installLoomFocusDiagnostics(page: Page) {
  await page.addInitScript(() => {
    const samples: FocusSample[] = [];
    (window as ProbeWindow).loomFocusSamples = samples;
    const record = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.matches("#gravity-loom button, #gravity-loom summary")
      )
        return;
      const rect = target.getBoundingClientRect();
      samples.push({
        event: event.type,
        key: event.key,
        target: target.textContent?.trim() ?? "",
        active: document.activeElement?.textContent?.trim() ?? null,
        top: rect.top,
        bottom: rect.bottom,
        scrollY,
        viewportHeight: innerHeight,
        documentFocused: document.hasFocus(),
        visibility: document.visibilityState,
        disabled: target.getAttribute("aria-disabled"),
      });
      if (samples.length > 32) samples.shift();
    };
    // Capture keydown before a button's native activation and keyup afterward.
    // Space activates on keyup; its resulting state is recorded by the next input
    // or the existing assertion failure, rather than by adding another timer.
    window.addEventListener("keydown", record, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keyup", record, { capture: true, passive: true });
  });
}

export async function readLoomFocusDiagnostics(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const rect = active?.getBoundingClientRect();
    return {
      samples: (window as ProbeWindow).loomFocusSamples ?? [],
      final: {
        active: active?.outerHTML,
        rect: rect?.toJSON(),
        scrollY,
        viewportHeight: innerHeight,
        documentFocused: document.hasFocus(),
        visibility: document.visibilityState,
        hash: location.hash,
      },
    };
  });
}

export async function attachLoomFocusDiagnostics(page: Page, info: TestInfo) {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  try {
    await info.attach("loom-focus-state", {
      body: JSON.stringify(await readLoomFocusDiagnostics(page), null, 2),
      contentType: "application/json",
    });
  } catch (error) {
    // A closed/crashed page must not replace the original test failure.
    await info.attach("loom-focus-state-unavailable", {
      body: String(error),
      contentType: "text/plain",
    });
  }
}
