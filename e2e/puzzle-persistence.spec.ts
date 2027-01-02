import { test, expect, type Page } from "@playwright/test";
import { solvedBoard, rotateTile } from "../src/domain/playground/route-puzzle";
import {
  freshProgress,
  ROUTE_PROGRESS_KEY,
} from "../src/features/playground/connection-puzzle/route-progress";

type Faults = { denyReads: boolean; denyWrites: boolean; writes: number };
type FaultWindow = typeof window & { puzzleStorageFaults: Faults };

async function installFaults(page: Page) {
  await page.addInitScript((key) => {
    const faults = { denyReads: false, denyWrites: false, writes: 0 };
    Object.assign(window, { puzzleStorageFaults: faults });
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.getItem = function (name) {
      if (this === window.localStorage && name === key && faults.denyReads)
        throw new DOMException("Read denied", "SecurityError");
      return getItem.call(this, name);
    };
    Storage.prototype.setItem = function (name, value) {
      if (this === window.localStorage && name === key) {
        faults.writes++;
        if (faults.denyWrites)
          throw new DOMException("Full", "QuotaExceededError");
      }
      return setItem.call(this, name, value);
    };
  }, ROUTE_PROGRESS_KEY);
}

for (const [label, raw] of [
  ["malformed", "{bad"],
  ["unsupported", JSON.stringify({ ...freshProgress(), version: 99 })],
] as const) {
  test(`${label} initial saves remain untouched until explicit play`, async ({
    page,
  }) => {
    await installFaults(page);
    await page.goto("/");
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
      key: ROUTE_PROGRESS_KEY,
      raw,
    });
    await page.goto("/#connection-game");
    await expect(page.locator(".route-save")).toContainText(
      "could not be read",
    );
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        ROUTE_PROGRESS_KEY,
      ),
    ).toBe(raw);
    expect(
      await page.evaluate(
        () => (window as FaultWindow).puzzleStorageFaults.writes,
      ),
    ).toBe(1);
    await page.getByRole("button", { name: /Row 1, column 1:/ }).press("Space");
    await expect(page.locator(".route-score")).toContainText("1 turn");
    await expect(page.locator(".route-save")).toContainText("Progress saved");
    await page.reload();
    await expect(page.locator(".route-score")).toContainText("1 turn");
  });
}

test("recovering an identical readable save clears a stale read warning without writing", async ({
  page,
}) => {
  await installFaults(page);
  await page.goto("/");
  await page.evaluate(
    ({ key, progress }) => {
      localStorage.setItem(key, JSON.stringify(progress));
      (window as FaultWindow).puzzleStorageFaults.denyReads = true;
    },
    { key: ROUTE_PROGRESS_KEY, progress: freshProgress() },
  );
  await page.goto("/#connection-game");
  await expect(page.locator(".route-save")).toContainText("this visit only");
  await page.evaluate(() => {
    (window as FaultWindow).puzzleStorageFaults.denyReads = false;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".route-save")).toContainText("Progress saved");
  await expect(page.locator(".route-score")).toContainText("0 turns");
  expect(
    await page.evaluate(
      () => (window as FaultWindow).puzzleStorageFaults.writes,
    ),
  ).toBe(1);
});

test("quota recovery keeps unsaved turns and Undo until an explicit successful retry", async ({
  page,
}) => {
  await installFaults(page);
  await page.goto("/#connection-game");
  const tile = page.getByRole("button", { name: /Row 1, column 1:/ });
  await tile.press("Space");
  await expect(page.locator(".route-score")).toContainText("1 turn");
  const saved = await page.evaluate(
    (key) => localStorage.getItem(key),
    ROUTE_PROGRESS_KEY,
  );
  await page.evaluate(() => {
    (window as FaultWindow).puzzleStorageFaults.denyWrites = true;
  });
  await tile.press("Space");
  await expect(page.locator(".route-score")).toContainText("2 turns");
  await expect(page.locator(".route-save")).toContainText("this visit only");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".route-save")).toContainText("this visit only");
  await expect(
    page.getByRole("button", { name: "Undo turn", exact: true }),
  ).toBeEnabled();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), ROUTE_PROGRESS_KEY),
  ).toBe(saved);
  await page.evaluate(() => {
    (window as FaultWindow).puzzleStorageFaults.denyWrites = false;
  });
  // Recovery alone neither writes nor claims that the unsaved turn persisted.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".route-save")).toContainText("this visit only");
  await tile.press("Space");
  await expect(page.locator(".route-score")).toContainText("3 turns");
  await expect(page.locator(".route-save")).toContainText("Progress saved");
  await page.reload();
  await expect(page.locator(".route-score")).toContainText("3 turns");
  await expect(
    page.getByRole("button", { name: "Undo turn", exact: true }),
  ).toBeDisabled();
});

test("delayed conflicting saves replace unsaved local work before accepting a retry", async ({
  page,
  context,
}) => {
  await installFaults(page);
  await page.addInitScript(() => {
    for (const type of ["storage", "focus"])
      window.addEventListener(
        type,
        (event) => event.stopImmediatePropagation(),
        true,
      );
  });
  await page.goto("/#connection-game");
  await page.getByLabel("Choose a puzzle").selectOption("1");
  const first = page.getByRole("button", { name: /Row 1, column 1:/ });
  const initial = await first.getAttribute("aria-label");
  await page.evaluate(() => {
    (window as FaultWindow).puzzleStorageFaults.denyWrites = true;
  });
  await first.press("Space");
  await page
    .getByRole("button", { name: "Give me a hint", exact: true })
    .press("Enter");
  await expect(page.locator(".route-hint [role=status]")).not.toBeEmpty();
  await expect(page.locator(".route-save")).toContainText("this visit only");

  const other = await context.newPage();
  await other.goto("/#connection-game");
  await other.getByRole("button", { name: /Row 1, column 2:/ }).press("Space");
  await expect(other.locator(".route-score")).toContainText("1 turn");
  const remoteSave = await other.evaluate(
    (key) => localStorage.getItem(key),
    ROUTE_PROGRESS_KEY,
  );
  await page.evaluate(() => {
    (window as FaultWindow).puzzleStorageFaults.denyWrites = false;
  });
  const attempted = page.getByRole("button", { name: /Row 1, column 3:/ });
  const before = await attempted.getAttribute("aria-label");
  const writes = await page.evaluate(
    () => (window as FaultWindow).puzzleStorageFaults.writes,
  );
  await attempted.press("Space");
  await expect(page.locator(".route-save")).toContainText(
    "try your action again",
  );
  await expect(page.getByLabel("Choose a puzzle")).toHaveValue("1");
  await expect(first).toHaveAttribute("aria-label", initial!);
  await expect(attempted).toHaveAttribute("aria-label", before!);
  await expect(page.locator(".route-hint [role=status]")).toBeEmpty();
  await expect(
    page.getByRole("button", { name: "Undo turn", exact: true }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => (window as FaultWindow).puzzleStorageFaults.writes,
    ),
  ).toBe(writes);
  expect(
    await other.evaluate(
      (key) => localStorage.getItem(key),
      ROUTE_PROGRESS_KEY,
    ),
  ).toBe(remoteSave);
  await attempted.press("Space");
  await expect(page.locator(".route-score")).toContainText("2 turns");
  await expect(other.locator(".route-score")).toContainText("2 turns");
  await other.close();
});

test("saved progress only advertises Undo for a board with visit history", async ({
  page,
}) => {
  await page.goto("/#connection-game");
  const saved = page.locator(".route-save");
  const undo = page.getByRole("button", { name: "Undo turn" });
  const choose = page.getByLabel("Choose a puzzle");
  const tile = page.getByRole("button", { name: /Row 1, column 1:/ });
  const expectHistory = async (available: boolean) => {
    await expect(undo).toBeEnabled({ enabled: available });
    await expect(saved).toContainText("Progress saved in this browser.");
    if (available) await expect(saved).toContainText("Undo is available");
    else await expect(saved).not.toContainText("Undo is available");
  };

  await tile.press("Space");
  await expectHistory(true);
  await choose.selectOption("1");
  await expectHistory(false);
  await choose.selectOption("0");
  await expectHistory(true);
  await undo.press("Enter");
  await expectHistory(false);
  await tile.press("Space");
  await expectHistory(true);
  await page.reload();
  await expect(page.locator(".route-score")).toContainText("1 turn");
  await expectHistory(false);
});

test("a rotation at the safe integer limit cannot erase other boards or break completion", async ({
  page,
}) => {
  const progress = freshProgress();
  const tiles = [...solvedBoard(0)];
  tiles[0] = rotateTile(rotateTile(rotateTile(tiles[0])));
  const initial = JSON.stringify({
    ...progress,
    boards: [
      {
        ...progress.boards[0],
        tiles,
        moves: 12,
        rotations: Number.MAX_SAFE_INTEGER,
      },
      ...progress.boards.slice(1),
    ],
    records: [
      progress.records[0],
      { unassisted: 12, assisted: null },
      progress.records[2],
    ],
  });
  await page.goto("/");
  await page.evaluate(
    ({ key, initial }) => localStorage.setItem(key, initial),
    { key: ROUTE_PROGRESS_KEY, initial },
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?via=save#connection-game");
  const first = page.locator(".route-tile").first();
  await first.press("Space");
  expect(errors).toEqual([]);
  await expect(first).toBeFocused();
  await expect(first).toBeDisabled();
  await expect(page.locator(".route-feedback")).toContainText("Start again");
  const stored = () =>
    page.evaluate((key) => localStorage.getItem(key), ROUTE_PROGRESS_KEY);
  expect(await stored()).toBe(initial);
  await page
    .getByRole("button", { name: "Start again", exact: true })
    .press("Enter");
  await expect(first).toBeEnabled();
  await first.press("Space");
  await expect(page.locator(".route-score")).toContainText("1 turn");
  await page.reload();
  await expect(page.locator(".route-score")).toContainText("1 turn");
  expect(JSON.parse((await stored())!).records[1].unassisted).toBe(12);
  expect(errors).toEqual([]);
});
