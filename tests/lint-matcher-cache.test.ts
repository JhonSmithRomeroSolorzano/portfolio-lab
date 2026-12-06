import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("ESLint's resolved matcher keeps default case sensitivity after unrelated option objects", () => {
  const require = createRequire(import.meta.url);
  const fromESLint = createRequire(require.resolve("eslint"));
  const minimatch: typeof import("minimatch").minimatch =
    fromESLint("minimatch").minimatch;
  const pattern = "src/**/matcher-cache-boundary.ts";
  const upper = "src/features/MATCHER-CACHE-BOUNDARY.TS";
  const lower = "src/features/matcher-cache-boundary.ts";

  // Exercise GHSA-3924-r96c-gp9w in the actual consumer's resolved package.
  // The own key must not become a cached matcher's inherited nocase option.
  const options = JSON.parse('{"__proto__":{"nocase":true}}');
  minimatch(upper, pattern, options);
  assert.equal(minimatch(upper, pattern), false);
  assert.equal(minimatch(upper, pattern, {}), false);
  assert.equal(minimatch(lower, pattern), true);
  assert.equal(minimatch(upper, pattern, { nocase: true }), true);
  assert.equal(minimatch(upper, pattern), false);
});
