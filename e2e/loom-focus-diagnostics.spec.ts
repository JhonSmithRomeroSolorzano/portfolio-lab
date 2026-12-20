import { expect, test } from "@playwright/test";
import {
  installLoomFocusDiagnostics,
  readLoomFocusDiagnostics,
} from "./helpers/loom-focus-diagnostics";

for (const displacement of ["before", "after"] as const) {
  test(`loom diagnostics distinguish ${displacement}-activation displacement`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await installLoomFocusDiagnostics(page);
    await page.route("**/focus-probe", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<article id="gravity-loom"><button aria-disabled="false">Add attractor</button></article>',
      }),
    );
    await page.goto("/focus-probe");
    const action = page.getByRole("button", { name: "Add attractor" });
    await action.focus();
    await page.evaluate((displacement) => {
      const button = document.querySelector("button")!;
      const move = () => {
        button.style.transform = "translateY(1000px)";
      };
      if (displacement === "before") move();
      button.addEventListener("click", () => {
        if (displacement === "after") move();
        button.setAttribute("aria-disabled", "true");
      });
    }, displacement);
    // Use the existing focus; locator.press would focus the displaced node again.
    await page.keyboard.press("Enter");
    await expect(action).toBeFocused();
    await expect(action).not.toBeInViewport();
    const evidence = await readLoomFocusDiagnostics(page);
    expect(evidence.samples.map(({ event }) => event)).toEqual([
      "keydown",
      "keyup",
    ]);
    expect(evidence.samples[0].disabled).toBe("false");
    expect(evidence.samples[1].disabled).toBe("true");
    expect(evidence.samples[0].top > 900).toBe(displacement === "before");
    expect(evidence.samples[1].top).toBeGreaterThan(900);
    expect(evidence.final.rect?.top).toBeGreaterThan(900);
    expect(evidence.final.active).toContain('aria-disabled="true"');
    expect(
      evidence.samples.every(({ active }) => active === "Add attractor"),
    ).toBe(true);
  });
}
