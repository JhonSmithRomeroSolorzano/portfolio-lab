import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`late storage clear cannot undo newer theme and motion choices at ${width}px`, async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    await other.goto("/");
    await other.evaluate(() => localStorage.setItem("unrelated", "1"));
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    await page.goto("/?source=review#resume");
    const theme = page.locator(".theme-toggle");
    await expect(theme).toBeEnabled();
    // Hold an actual cross-tab notification until the visitor has saved both choices.
    await page.evaluate(() => {
      window.addEventListener(
        "storage",
        (event) => {
          if (event.key !== null) return;
          event.stopImmediatePropagation();
          const { key, newValue, oldValue, storageArea, url } = event;
          window.addEventListener(
            "release-clear",
            () => {
              window.dispatchEvent(
                new StorageEvent("storage", {
                  key,
                  newValue,
                  oldValue,
                  storageArea,
                  url,
                }),
              );
            },
            { once: true },
          );
          document.documentElement.dataset.clearHeld = "yes";
        },
        { capture: true, once: true },
      );
    });
    await other.evaluate(() => localStorage.clear());
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-clear-held", "yes");
    await theme.press("Enter");
    await page.locator(".motion-settings summary").press("Enter");
    const reduced = page.getByRole("radio", { name: "Reduce animation" });
    await reduced.press("Space");
    await expect(reduced).toBeChecked();
    await expect(root).toHaveAttribute("data-theme", "dark");
    await page.evaluate(async () => {
      window.dispatchEvent(new Event("release-clear"));
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
    });
    expect(
      await page.evaluate(() => [
        localStorage.getItem("portfolio-theme"),
        localStorage.getItem("portfolio-motion"),
      ]),
    ).toEqual(["dark", "reduce"]);
    await expect.soft(root).toHaveAttribute("data-motion", "reduce");
    await expect(root).toHaveAttribute("data-theme", "dark");
    await expect(reduced).toBeChecked();
    await expect(reduced).toBeFocused();
    await expect(page).toHaveURL(/\?source=review#resume$/);
    // A subsequent genuine clear still restores the device defaults.
    await other.evaluate(() => localStorage.clear());
    await expect(root).toHaveAttribute("data-theme", "light");
    await expect(root).toHaveAttribute("data-motion", "full");
    await expect(reduced).not.toBeChecked();
  });
}
