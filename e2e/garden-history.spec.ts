import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    test(`garden history exposes only visited nodes in order at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/#algorithm-garden");
      const history = page.getByRole("list", {
        name: "Your traversal",
        exact: true,
      });
      const items = history.getByRole("listitem");
      const visit = async (id: string) => {
        const node = page.getByRole("button", {
          name: new RegExp(`^Node ${id}(,|$)`),
        });
        await node.press("Enter");
        await expect(node).toBeFocused();
      };
      await expect(history).toBeVisible();
      await expect(items).toHaveCount(0);
      await expect(history).toHaveText("·······");
      const emptyBounds = await history.boundingBox();
      await visit("A");
      await visit("C");
      await expect(items).toHaveText(["A"]);
      await page
        .getByRole("button", { name: "Hint the next node" })
        .press("Enter");
      await expect(items).toHaveText(["A"]);
      for (const id of ["B", "C", "D", "E", "F", "G"]) await visit(id);
      await expect(items).toHaveText(["A", "B", "C", "D", "E", "F", "G"]);
      const fullBounds = await history.boundingBox();
      expect(fullBounds!.width).toBe(emptyBounds!.width);
      expect(fullBounds!.height).toBe(emptyBounds!.height);
      await page.getByRole("button", { name: "Reset garden" }).press("Enter");
      await expect(items).toHaveCount(0);
      await page
        .getByRole("button", { name: /Down the branches/ })
        .press("Enter");
      for (const id of ["A", "B", "D", "E", "C", "F", "G"]) await visit(id);
      await expect(items).toHaveText(["A", "B", "D", "E", "C", "F", "G"]);
      await page
        .getByRole("button", { name: "Open canopy", exact: true })
        .press("Enter");
      await expect(items).toHaveCount(0);
      await expect(history).toHaveText("······");
      await visit("A");
      await expect(items).toHaveText(["A"]);
      await page
        .getByRole("button", { name: /Across the rows/ })
        .press("Enter");
      await expect(items).toHaveCount(0);
    });
  }
}
