import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("Babel's resolved range parsers handle long prefixes within a bounded process", () => {
  // Isolate hostile input: a vulnerable resolution must fail this check without
  // blocking the test runner. This is a safety bound, not a speed benchmark.
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      String.raw`
      const assert = require("node:assert/strict");
      const { createRequire } = require("node:module");
      for (const consumer of ["@babel/core", "@babel/helper-compilation-targets"]) {
        const resolved = createRequire(require.resolve(consumer));
        const semver = resolved("semver");
        const prefix = "v".repeat(500_000);
        assert.equal(new semver.Range(">= " + prefix + "1").range, ">=1.0.0");
        assert.throws(() => new semver.Range(prefix), TypeError);
        assert.equal(semver.satisfies("26.13.0", ">= 26.13.0 < 27"), true);
        assert.equal(semver.satisfies("27.0.0", ">= 26.13.0 < 27"), false);
        assert.equal(semver.satisfies("26.13.0-rc.1", ">= 26.13.0 < 27"), false);
      }
      process.stdout.write("range checks completed");
    `,
    ],
    {
      cwd: new URL("..", import.meta.url),
      encoding: "utf8",
      timeout: 5_000,
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024,
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "range checks completed");
});
