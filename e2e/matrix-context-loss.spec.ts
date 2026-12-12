import { expect, test } from "@playwright/test";

type Surface = "visible" | "atlas" | "light" | "bloom";
type BufferWindow = Window & {
  __matrixBuffers: Partial<Record<Surface, HTMLCanvasElement>>;
};
const cases: { theme: "light" | "dark"; reduced: boolean; surface: Surface }[] =
  [
    { theme: "light", reduced: false, surface: "visible" },
    { theme: "light", reduced: true, surface: "visible" },
    { theme: "dark", reduced: false, surface: "visible" },
    { theme: "dark", reduced: true, surface: "visible" },
    { theme: "dark", reduced: false, surface: "atlas" },
    { theme: "light", reduced: false, surface: "light" },
    { theme: "dark", reduced: true, surface: "bloom" },
  ];
// Controlled lifecycle injection checks recovery, not physical GPU exhaustion.
for (const { theme, reduced, surface } of cases)
  test(`Matrix ${surface} context loss restores readable text in ${theme} with reduced motion ${reduced}`, async ({
    page,
  }) => {
    const width = reduced ? 390 : 1440;
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({
      colorScheme: theme,
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await page.addInitScript(() => {
      const buffers: BufferWindow["__matrixBuffers"] = ((
        window as unknown as BufferWindow
      ).__matrixBuffers = {});
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (
        ...args: unknown[]
      ) {
        // Observe the real compositing graph: cropped glyph atlas, assembled
        // name light, then the bloom copied to the visible background.
        if (args[0] instanceof HTMLCanvasElement) {
          if (this.canvas.classList.contains("matrix-canvas")) {
            buffers.visible = this.canvas;
            buffers[args.length === 9 ? "atlas" : "bloom"] = args[0];
          } else if (this.shadowBlur === 6) buffers.light = args[0];
        }
        Reflect.apply(draw, this, args);
      };
    });
    await page.goto("/?review=matrix-recovery");
    const backdrop = page.locator(".matrix-backdrop");
    const heading = page.getByRole("heading", {
      level: 1,
      name: "Jhon Smith Romero.",
      exact: true,
    });
    await expect(heading).toHaveAttribute("data-name-renderer", "background");
    await expect(backdrop).toHaveAttribute("data-playing", String(!reduced));
    const bounds = await heading.boundingBox();
    const canvas = page.locator(".matrix-canvas");
    const loss = await canvas.evaluate((node: HTMLCanvasElement, surface) => {
      const ctx = node.getContext("2d")!;
      const draw = ctx.drawImage.bind(ctx);
      node.dataset.paintsAfterLoss = "0";
      ctx.drawImage = (...args: unknown[]) => {
        node.dataset.paintsAfterLoss = String(
          Number(node.dataset.paintsAfterLoss) + 1,
        );
        Reflect.apply(draw, ctx, args);
      };
      const event = new Event("contextlost", { cancelable: true });
      const buffers = (window as unknown as BufferWindow).__matrixBuffers;
      buffers[surface]!.dispatchEvent(event);
      return event.defaultPrevented;
    }, surface);
    await expect(page.locator(".matrix-still")).toBeVisible();
    await expect(heading.locator(".name-letter-ink").first()).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(heading).not.toHaveAttribute("data-name-renderer");
    await expect(page.locator(".workbench-intro")).toHaveCSS(
      "mask-image",
      "none",
    );
    await expect(backdrop).toHaveAttribute("data-playing", "false");
    expect(loss).toBe(true);
    expect(await heading.boundingBox()).toEqual(bounds);
    expect(
      await page.evaluate(() =>
        Object.values((window as unknown as BufferWindow).__matrixBuffers).map(
          (node) => [node.width, node.height],
        ),
      ),
    ).toEqual(Array.from({ length: 4 }, () => [1, 1]));
    const time = await backdrop.getAttribute("data-time");

    // A late restore and environment changes must not reactivate the disposed
    // renderer or hide the plain heading while new name geometry is registered.
    await canvas.evaluate((node) => {
      node.dispatchEvent(new Event("contextlost", { cancelable: true }));
      node.dispatchEvent(new Event("contextrestored"));
    });
    await page
      .getByRole("button", { name: /Switch to .* theme/ })
      .press("Enter");
    await page.setViewportSize({ width: width + 20, height: 1000 });
    await page.emulateMedia({
      reducedMotion: reduced ? "no-preference" : "reduce",
    });
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("scroll"));
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 8;
          const next = () =>
            --frames ? requestAnimationFrame(next) : resolve();
          requestAnimationFrame(next);
        }),
    );
    await expect(page.locator(".matrix-still")).toBeVisible();
    await expect(heading.locator(".name-letter-ink").first()).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(heading).not.toHaveAttribute("data-name-renderer");
    await expect(backdrop).toHaveAttribute("data-playing", "false");
    expect(await backdrop.getAttribute("data-time")).toBe(time);
    expect(
      await canvas.evaluate((node: HTMLCanvasElement) => ({
        width: node.width,
        height: node.height,
        paints: node.dataset.paintsAfterLoss,
      })),
    ).toEqual({ width: 1, height: 1, paints: "0" });
    await page.getByRole("link", { name: "Skip to content" }).press("Enter");
    await expect(page.locator("main")).toBeFocused();
    await expect(page).toHaveURL(/\?review=matrix-recovery#main$/);
  });
