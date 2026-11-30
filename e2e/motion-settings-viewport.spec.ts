import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  for (const width of [640, 1280]) {
    test(`motion settings fit a short viewport at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 240 });
      await page.goto("/");
      const summary = page.locator(".motion-settings summary");
      await summary.press("Enter");
      const panel = page.locator(".motion-settings-panel");
      await expect(panel).toBeInViewport({ ratio: 1 });
      const reduce = panel.getByRole("radio", { name: "Reduce animation" });
      await reduce.press("Space");
      await expect(reduce).toBeChecked();
      await expect(reduce).toBeInViewport({ ratio: 1 });
      const help = panel.locator("#motion-preference-help");
      await help.scrollIntoViewIfNeeded();
      await expect(help).toBeInViewport({ ratio: 1 });
      await test.step("audit the open landscape settings", async () => {
        const result = await new AxeBuilder({ page })
          .include(".motion-settings")
          .analyze();
        expect(result.violations).toEqual([]);
      });
      await page.keyboard.press("Escape");
      await expect(panel).not.toBeVisible();
      await expect(summary).toBeFocused();
      await page.setViewportSize({ width, height: 320 });
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await summary.press("Enter");
      await expect(panel).toBeInViewport({ ratio: 1 });
      await reduce.press("Space");
      await expect(reduce).toBeInViewport({ ratio: 1 });
      await help.scrollIntoViewIfNeeded();
      await expect(help).toBeInViewport({ ratio: 1 });
      await test.step("audit the open settings with enlarged text", async () => {
        const result = await new AxeBuilder({ page })
          .include(".motion-settings")
          .analyze();
        expect(result.violations).toEqual([]);
      });
    });
  }
}
