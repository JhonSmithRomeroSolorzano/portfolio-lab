import { expect, test } from "@playwright/test";
import { solvedBoard } from "../src/domain/playground/route-puzzle";
import {
  freshProgress,
  ROUTE_PROGRESS_KEY,
} from "../src/features/playground/connection-puzzle/route-progress";

for (const source of [
  "Undo turn",
  "Go to hinted tile",
  "Next puzzle",
  "Give me a hint",
] as const) {
  test(`a synced board keeps keyboard focus in the puzzle when ${source} becomes unavailable`, async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    await other.goto("/");
    const initial = freshProgress();
    const solved = {
      ...initial,
      boards: initial.boards.map((board, i) =>
        i === 0
          ? { ...board, tiles: solvedBoard(0), moves: 12, rotations: 12 }
          : board,
      ),
    };
    const save = (progress: typeof initial) =>
      other.evaluate(
        ({ key, progress }) =>
          localStorage.setItem(key, JSON.stringify(progress)),
        { key: ROUTE_PROGRESS_KEY, progress },
      );
    if (source === "Next puzzle") await save(solved);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.bringToFront();
    await page.goto("/?from=portfolio#connection-game");
    const puzzle = page.locator(".route-game");
    if (source === "Undo turn")
      await puzzle.locator(".route-tile").first().press("Space");
    if (source === "Go to hinted tile")
      await puzzle
        .getByRole("button", { name: "Give me a hint" })
        .press("Enter");
    const action = puzzle.getByRole("button", { name: source });
    await expect(action).toBeEnabled();
    await action.scrollIntoViewIfNeeded();
    await action.focus();
    await expect(action).toBeFocused();
    await save(source === "Give me a hint" ? solved : initial);
    await expect(puzzle.locator(".route-save")).toContainText("another tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .not.toBe("BODY");
    const replacement =
      source === "Next puzzle"
        ? puzzle.locator(".route-save")
        : puzzle.locator(".route-records summary");
    await expect(replacement).toBeFocused();
    await expect(replacement).toBeInViewport();
    if (source === "Next puzzle") {
      await page.keyboard.press("Shift+Tab");
      await expect(puzzle.locator('.route-tile[tabindex="0"]')).toBeFocused();
    } else {
      await page.keyboard.press("Enter");
      await expect(puzzle.locator(".route-records")).toHaveAttribute(
        "open",
        "",
      );
    }
    await expect(page).toHaveURL(/\?from=portfolio#connection-game$/);
  });
}
