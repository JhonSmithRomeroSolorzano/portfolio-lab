import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import {
  installLifecycleProbe,
  readLifecycleSnapshot,
} from "./helpers/lifecycle-probe";

let fixture: string;
test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/stack-flow-probe.ts", import.meta.url),
        ),
        formats: ["es"],
        fileName: "stack-flow-probe",
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing fixture bundle");
  const entry = output.output.find(
    (item) => item.type === "chunk" && item.isEntry,
  );
  if (!entry || entry.type !== "chunk")
    throw new Error("Missing fixture entry");
  fixture = entry.code;
});

async function resources(page: Page) {
  const { resources, intervals } = await page.evaluate(readLifecycleSnapshot);
  return {
    scroll: resources["window:scroll:false"] ?? 0,
    resize: resources["window:resize:false"] ?? 0,
    visibility: resources["document:visibilitychange:false"] ?? 0,
    intervals,
  };
}

async function openProbe(page: Page, observer: boolean, fixed = false) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  if (!observer)
    await page.addInitScript(() => {
      Object.defineProperty(window, "IntersectionObserver", {
        configurable: true,
        value: undefined,
      });
    });
  await page.addInitScript(installLifecycleProbe);
  await page.route("**/__stack-flow", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<style>
        body { margin: 0; height: 2400px; }
        #drawing { position: ${fixed ? "fixed" : "absolute"}; top: 800px; left: 0; width: 200px; height: 200px; }
        button { position: fixed; top: 0; }
        #explore { left: 100px; } #leave { left: 200px; }
      </style><button id="unmount">Unmount</button><div id="probe"></div>`,
    }),
  );
  await page.goto("/__stack-flow");
  const before = await resources(page);
  await page.addScriptTag({ type: "module", content: fixture });
  const drawing = page.locator("#drawing");
  await expect(drawing).toHaveAttribute("data-playing", "false");
  return { drawing, before };
}

for (const exit of ["scroll", "resize"] as const) {
  test(`stack tour follows ${exit} visibility without IntersectionObserver`, async ({
    page,
  }) => {
    const { drawing, before } = await openProbe(page, false, exit === "resize");
    const enter = async () => {
      if (exit === "scroll") await page.evaluate(() => scrollTo(0, 1));
      else await page.setViewportSize({ width: 1280, height: 801 });
    };
    const leave = async () => {
      if (exit === "scroll") await page.evaluate(() => scrollTo(0, 0));
      else await page.setViewportSize({ width: 1280, height: 800 });
    };
    await enter();
    await expect(drawing).toHaveAttribute("data-playing", "true");
    await expect.poll(async () => (await resources(page)).intervals).toBe(1);
    await leave();
    await expect(drawing).toHaveAttribute("data-playing", "false");
    await expect.poll(async () => (await resources(page)).intervals).toBe(0);
    const tour = Number(await drawing.getAttribute("data-tour"));
    await enter();
    await expect(drawing).toHaveAttribute("data-playing", "true");
    await expect(drawing).toHaveAttribute("data-tour", String(tour + 1));
    await expect(drawing).toHaveAttribute("data-step", "0");
    await page.getByRole("button", { name: "Unmount", exact: true }).click();
    await expect(drawing).toHaveCount(0);
    await expect.poll(() => resources(page)).toEqual(before);
  });
}

for (const observer of [false, true]) {
  test(`stack visibility preserves motion, focus and tab gates with observer ${observer}`, async ({
    page,
  }) => {
    const { drawing, before } = await openProbe(page, observer);
    await page.evaluate(() => scrollTo(0, 700));
    await expect(drawing).toHaveAttribute("data-playing", "true");
    await expect
      .poll(() => resources(page))
      .toEqual({
        ...before,
        visibility: before.visibility + 1,
        scroll: before.scroll + Number(!observer),
        resize: before.resize + Number(!observer),
        intervals: before.intervals + 1,
      });
    await page.getByRole("button", { name: "Explore", exact: true }).click();
    await expect(drawing).toHaveAttribute("data-playing", "false");
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(drawing).toHaveAttribute("data-playing", "true");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(drawing).toHaveAttribute("data-playing", "false");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(drawing).toHaveAttribute("data-playing", "true");
    for (const hidden of [true, false]) {
      await page.evaluate((value) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          value,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
      await expect(drawing).toHaveAttribute("data-playing", String(!hidden));
      await expect
        .poll(async () => (await resources(page)).intervals)
        .toBe(Number(!hidden));
    }
    await page.getByRole("button", { name: "Unmount", exact: true }).click();
    await expect(drawing).toHaveCount(0);
    await expect.poll(() => resources(page)).toEqual(before);
  });
}
