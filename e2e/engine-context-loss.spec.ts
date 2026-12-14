import { expect, test } from "@playwright/test";

// Platform-event injection checks recovery ownership, not physical GPU failure.
for (const theme of ["light", "dark"] as const)
  for (const state of ["playing", "paused", "reduced"] as const)
    test(`engine releases drawing resources after ${state} context loss in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: state === "playing" ? 1440 : 390,
        height: 1000,
      });
      await page.addInitScript(
        (value) => localStorage.setItem("portfolio-theme", value),
        theme,
      );
      await page.emulateMedia({
        reducedMotion: state === "reduced" ? "reduce" : "no-preference",
      });
      await page.goto("/?review=engine-recovery#jet-engine");
      const engine = page.locator(".jet-engine");
      const canvas = engine.locator(".engine-canvas");
      const fallback = engine.locator(".engine-fallback");
      await expect(canvas).toBeVisible();
      await expect
        .poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.width))
        .toBeGreaterThan(1);
      await expect(engine).toHaveAttribute(
        "data-playing",
        state === "reduced" ? "false" : "true",
      );
      if (state === "paused")
        await engine
          .getByRole("button", { name: "Pause engine" })
          .press("Enter");
      const restorationDeclined = await canvas.evaluate(
        (node: HTMLCanvasElement) => {
          const ctx = node.getContext("2d")!;
          const paint = ctx.putImageData.bind(ctx);
          node.dataset.paintsAfterLoss = "0";
          ctx.putImageData = (
            ...args: [ImageData, number, number, ...number[]]
          ) => {
            node.dataset.paintsAfterLoss = String(
              Number(node.dataset.paintsAfterLoss) + 1,
            );
            Reflect.apply(paint, ctx, args);
          };
          const loss = new Event("contextlost", { cancelable: true });
          node.dispatchEvent(loss);
          return loss.defaultPrevented;
        },
      );
      await expect(fallback).toBeVisible();
      await expect(engine).toHaveAttribute("data-playing", "false");
      await expect(
        engine.getByRole("button", { name: "Play engine" }),
      ).toBeDisabled();
      const speed = engine.getByRole("slider", { name: "Engine speed" });
      await speed.focus();
      await speed.press("End");
      await expect(speed).toHaveValue("100");
      await expect(speed).toBeFocused();
      const before = await fallback.innerHTML();
      await engine
        .getByRole("button", { name: "Reverse thrust" })
        .press("Enter");
      await expect(engine).toHaveAttribute("data-thrust", "reverse");
      await expect.poll(() => fallback.innerHTML()).not.toBe(before);
      await engine
        .getByRole("button", { name: "Reset", exact: true })
        .press("Enter");
      await expect(speed).toHaveValue("35");
      await expect(engine).toHaveAttribute("data-thrust", "forward");
      await canvas.evaluate((node) => {
        node.dispatchEvent(new Event("contextrestored"));
        node.dispatchEvent(new Event("contextlost", { cancelable: true }));
      });
      await page
        .getByRole("button", { name: /Switch to .* theme/ })
        .press("Enter");
      await page.setViewportSize({ width: 420, height: 1000 });
      await page.emulateMedia({
        reducedMotion: state === "reduced" ? "no-preference" : "reduce",
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let remaining = 8;
            const next = () =>
              --remaining ? requestAnimationFrame(next) : resolve();
            requestAnimationFrame(next);
          }),
      );
      await expect(fallback).toBeVisible();
      await expect(
        engine.getByRole("button", { name: "Play engine" }),
      ).toBeDisabled();
      await expect(page).toHaveURL(/\?review=engine-recovery#jet-engine$/);
      expect({
        restorationDeclined,
        ...(await canvas.evaluate((node: HTMLCanvasElement) => ({
          width: node.width,
          height: node.height,
          paints: node.dataset.paintsAfterLoss,
        }))),
      }).toEqual({
        restorationDeclined: true,
        width: 1,
        height: 1,
        paints: "0",
      });
    });
