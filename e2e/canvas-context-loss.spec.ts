import { expect, test } from "@playwright/test";

// Dispatch the platform lifecycle event deterministically; this is fault-injection
// coverage, not a claim that automated browsers reproduce physical GPU exhaustion.
for (const feature of ["signal-sculpture", "gravity-loom"] as const)
  for (const paused of [false, true])
    test(`${feature} retains working SVG controls after ${paused ? "paused" : "playing"} context loss`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: paused ? 390 : 1440, height: 1000 });
      await page.addInitScript(
        (theme) => localStorage.setItem("portfolio-theme", theme),
        paused ? "light" : "dark",
      );
      await page.goto(`/#${feature}`);
      const exhibit = page.locator(`#${feature}`);
      const stage = exhibit.locator(
        feature === "signal-sculpture" ? ".sculpture-stage" : ".loom-stage",
      );
      const form = exhibit.getByRole("button", {
        name: feature === "signal-sculpture" ? "Ribbon" : "Weave",
        exact: true,
      });
      await form.press("Enter");
      await expect(stage).toHaveAttribute("data-playing", "true");
      if (paused) {
        await exhibit
          .getByRole("button", { name: "Pause", exact: true })
          .press("Enter");
        await expect(stage).toHaveAttribute("data-playing", "false");
      }
      if (feature === "gravity-loom") {
        const previous = await stage.locator("canvas").elementHandle();
        await page
          .getByRole("button", { name: /Switch to .* theme/ })
          .press("Enter");
        await expect
          .poll(() => previous!.evaluate((node) => node.isConnected))
          .toBe(false);
        await expect(stage.locator("canvas")).toBeVisible();
      }
      const canvas = await stage.locator("canvas").elementHandle();
      expect(canvas).not.toBeNull();
      const restorationDeclined = await canvas!.evaluate(
        (node: HTMLCanvasElement) => {
          const ctx = node.getContext("2d")!;
          const clear = ctx.clearRect.bind(ctx);
          node.dataset.paintsAfterLoss = "0";
          ctx.clearRect = (...args) => {
            node.dataset.paintsAfterLoss = String(
              Number(node.dataset.paintsAfterLoss) + 1,
            );
            clear(...args);
          };
          const loss = new Event("contextlost", { cancelable: true });
          node.dispatchEvent(loss);
          return loss.defaultPrevented;
        },
      );
      expect(restorationDeclined).toBe(true);
      await expect(stage.locator("svg")).toBeVisible();
      await expect(stage).toHaveAttribute("data-playing", "false");
      await expect(
        exhibit.getByRole("button", { name: "Play", exact: true }),
      ).toBeDisabled();
      await expect(form).toHaveAttribute("aria-pressed", "true");
      if (feature === "signal-sculpture") {
        await exhibit
          .getByRole("button", { name: "Orbit", exact: true })
          .press("Enter");
        await expect(exhibit.getByRole("status")).toContainText(
          "Orbit shown as a static illustration",
        );
        await expect(stage.locator("svg circle")).toHaveCount(360);
      } else {
        const first = stage.locator("svg circle").first();
        const before = await first.getAttribute("cx");
        await stage.press("ArrowRight");
        await expect(first).not.toHaveAttribute("cx", before!);
        await expect(stage.locator("svg polyline")).not.toHaveCount(0);
      }
      // Neither environment invalidation nor a late restoration should revive a
      // renderer whose drawing resources have already been released.
      await canvas!.evaluate((node) =>
        node.dispatchEvent(new Event("contextrestored")),
      );
      await page.getByRole("button", { name: /Switch to .* theme/ }).click();
      await page.setViewportSize({ width: paused ? 420 : 1280, height: 1000 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let remaining = 8;
            const next = () =>
              --remaining ? requestAnimationFrame(next) : resolve();
            requestAnimationFrame(next);
          }),
      );
      await expect(stage.locator("svg")).toBeVisible();
      expect(
        await canvas!.evaluate((node) => node.dataset.paintsAfterLoss),
      ).toBe("0");
      await exhibit
        .getByRole("button", { name: "Reset", exact: true })
        .press("Enter");
      await expect(stage.locator("svg")).toBeVisible();
      await expect(
        exhibit.getByRole("button", { name: "Play", exact: true }),
      ).toBeDisabled();
    });

for (const reduced of [false, true])
  test(`Loom releases a captured gesture into the SVG fallback with reduced motion ${reduced}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await page.goto("/#gravity-loom");
    const stage = page.locator(".loom-stage");
    await expect(stage.locator("canvas")).toBeVisible();
    await stage.evaluate((node) =>
      node.addEventListener(
        "pointerdown",
        (event) => {
          node.dataset.testPointer = String((event as PointerEvent).pointerId);
        },
        { once: true },
      ),
    );
    const box = (await stage.boundingBox())!;
    // Use integer pointer coordinates: WebKit rounds injected fractional input.
    const x = Math.round(box.x + box.width * 0.65);
    const y = Math.round(box.y + box.height * 0.4);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y);
    await expect(stage).toHaveAttribute("data-dragging", "true");
    await stage
      .locator("canvas")
      .evaluate((node) =>
        node.dispatchEvent(new Event("contextlost", { cancelable: true })),
      );
    await expect(stage.locator("svg")).toBeVisible();
    await expect(stage).toHaveAttribute("data-dragging", "false");
    expect(
      await stage.evaluate((node) =>
        node.hasPointerCapture(Number(node.dataset.testPointer)),
      ),
    ).toBe(false);
    const point = stage.locator("svg circle").first();
    const border = await stage.evaluate((node) => ({
      x: node.clientLeft,
      y: node.clientTop,
    }));
    expect(Number(await point.getAttribute("cx"))).toBeCloseTo(
      x - box.x - border.x,
      4,
    );
    expect(Number(await point.getAttribute("cy"))).toBeCloseTo(
      y - box.y - border.y,
      4,
    );
    await page.mouse.up();
  });
