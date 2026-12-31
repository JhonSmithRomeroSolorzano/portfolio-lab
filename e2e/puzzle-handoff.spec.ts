import { expect, test, type Page } from "@playwright/test";
import { solvedBoard } from "../src/domain/playground/route-puzzle";
import {
  freshProgress,
  ROUTE_PROGRESS_KEY,
} from "../src/features/playground/connection-puzzle/route-progress";

function completed(level: number) {
  const initial = freshProgress();
  return {
    ...initial,
    level,
    boards: initial.boards.map((board, i) =>
      i === level
        ? { ...board, tiles: solvedBoard(i), moves: 12, rotations: 12 }
        : board,
    ),
  };
}

async function openBoard(page: Page, level: number) {
  await page.addInitScript(
    ({ key, progress }) => {
      localStorage.setItem(key, JSON.stringify(progress));
    },
    { key: ROUTE_PROGRESS_KEY, progress: completed(level) },
  );
  await page.goto("/?from=portfolio#connection-game");
  await expect(page.locator(".route-next")).toBeVisible();
  // Capture what is exposed when focus arrives, before any later rerender.
  await page.evaluate(() => {
    document.addEventListener("focusin", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement && target.matches(".route-tile")))
        return;
      target.dataset.labelOnFocus = target.getAttribute("aria-label")!;
      target.dataset.levelOnFocus =
        document.querySelector<HTMLSelectElement>("#route-level")!.value;
    });
  });
}

for (const [width, colorScheme] of [
  [390, "dark"],
  [1280, "light"],
] as const) {
  test(`Next exposes the committed puzzle at focus time (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const start = width === 390 ? 2 : 0;
    await openBoard(page, start);
    await page.locator(".route-next").press("Enter");
    const tiles = page.locator(".route-tile");
    const first = tiles.first();
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute(
      "data-level-on-focus",
      start === 2 ? "0" : "1",
    );
    await expect(first).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveURL(/\?from=portfolio#connection-game$/);
  });

  test(`Undo exposes the restored tile when it regains focus (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openBoard(page, 0);
    const tiles = page.locator(".route-tile");
    await tiles.first().press("ArrowRight");
    const second = tiles.nth(1);
    await expect(second).toBeFocused();
    const before = await second.getAttribute("aria-label");
    await page.keyboard.press("Space");
    await expect(second).not.toHaveAttribute("aria-label", before!);
    await page.getByRole("button", { name: "Undo turn" }).press("Enter");
    await expect(second).toBeFocused();
    await expect(second).toHaveAttribute("data-label-on-focus", before!);
    await expect(second).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.route-tile[tabindex="0"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\?from=portfolio#connection-game$/);
  });
}

test("a refused Next action keeps focus for a retry on the same completed board", async ({
  page,
}) => {
  await openBoard(page, 0);
  const next = page.locator(".route-next");
  await next.focus();
  // A change on another board is visible in storage before its event arrives.
  const incoming = completed(0);
  incoming.boards[1] = completed(1).boards[1];
  await page.evaluate(
    ({ key, progress }) => {
      localStorage.setItem(key, JSON.stringify(progress));
    },
    { key: ROUTE_PROGRESS_KEY, progress: incoming },
  );
  await page.keyboard.press("Enter");
  await expect(page.locator(".route-save")).toContainText(
    "try your action again",
  );
  await expect(page.locator("#route-level")).toHaveValue("0");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#route-level")).toHaveValue("1");
  await expect(page.locator(".route-tile").first()).toBeFocused();
});
