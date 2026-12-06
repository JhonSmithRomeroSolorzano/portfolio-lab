import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";

const workflow = readFileSync(
  new URL("../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);

test("the CI browser image matches the installed Playwright release", () => {
  const images = [
    ...workflow.matchAll(
      /image: mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:([a-f\d]{64})\s/g,
    ),
  ];
  assert.equal(images.length, 2, "Pin both preparation and validation images.");
  const { version } = JSON.parse(
    readFileSync(
      new URL("../node_modules/@playwright/test/package.json", import.meta.url),
      "utf8",
    ),
  ) as { version: string };
  for (const image of images)
    assert.equal(
      image[1],
      version,
      "Update the CI image tag and verified digest with @playwright/test so its browser executables match.",
    );
  assert.equal(images[0][2], images[1][2]);
});

function job(name: string) {
  const section = workflow.match(
    new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  \\w+:|$(?![\\s\\S]))`, "m"),
  );
  assert.ok(section, `Missing job ${name}.`);
  return section[1];
}

test("runtime, Node declarations, and every Node CI job share the supported release line", () => {
  const readJson = (path: string) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const pkg = readJson("../package.json");
  const lock = readJson("../package-lock.json");
  assert.equal(pkg.engines.node, ">=26.13.0 <27");
  assert.equal(lock.packages[""].engines.node, pkg.engines.node);
  assert.match(pkg.devDependencies["@types/node"], /^\^26\./);
  assert.match(lock.packages["node_modules/@types/node"].version, /^26\./);
  const runtimes = [...workflow.matchAll(/node-version: "([^"]+)"/g)];
  assert.equal(runtimes.length, 3);
  for (const runtime of runtimes) assert.equal(runtime[1], "26.13.0");
  for (const name of ["prepare", "validate", "verify"])
    assert.match(job(name), /node-version: "26\.13\.0"/);
});

test("release validates one shared build in isolated jobs without weakening gates", () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(scripts["test:browser"], "playwright test");
  assert.equal(scripts["pretest:browser"], undefined);
  assert.equal(scripts["posttest:browser"], undefined);
  const prepare = job("prepare");
  const validate = job("validate");
  const build = job("build");
  assert.match(prepare, /run: npm audit --audit-level=high/);
  assert.match(prepare, /run: npm run check/);
  assert.match(
    prepare,
    /name: production-dist\n\s+path: dist\/\n\s+if-no-files-found: error\n\s+retention-days: 7\b/,
    "Keep the tested build available for deferred private-preview synchronization.",
  );
  assert.match(validate, /needs: prepare/);
  assert.match(validate, /fail-fast: false/);
  const matrix = validate.match(/ {6}matrix:\n([\s\S]*?) {4}container:/);
  assert.ok(matrix);
  assert.equal(
    matrix[1].trim(),
    [
      "include:",
      '          - { suite: chromium, shard: "1/1", label: chromium }',
      '          - { suite: webkit, shard: "1/2", label: webkit-1 }',
      '          - { suite: webkit, shard: "2/2", label: webkit-2 }',
      "          - { suite: performance, label: performance }",
    ].join("\n"),
    "Run every browser shard and performance once with unique diagnostic labels.",
  );
  assert.match(validate, /name: validate \(\$\{\{ matrix.label \}\}\)/);
  assert.match(
    validate,
    /if: matrix.suite != 'performance'\n\s+run: npm run test:browser -- --project=\$\{\{ matrix.suite \}\} --shard=\$\{\{ matrix.shard \}\}\n/,
  );
  assert.match(
    validate,
    /if: matrix.suite == 'performance'\n\s+run: npm run audit:ci/,
  );
  assert.match(
    validate,
    /name: validation-diagnostics-\$\{\{ matrix.label \}\}/,
  );
  assert.match(build, /if: \$\{\{ always\(\) \}\}/);
  assert.match(build, /needs: \[prepare, validate\]/);
  for (const section of [validate, build]) {
    assert.match(
      section,
      /name: production-dist\n\s+path: dist\/\n\s+digest-mismatch: error/,
    );
    assert.doesNotMatch(section, /run: npm run (check|build)/);
  }
  assert.match(job("deploy"), /needs: build/);
  assert.match(job("verify"), /needs: deploy/);
  const verify = job("verify");
  assert.match(verify, /uses: actions\/download-artifact@[a-f\d]{40}/);
  assert.match(
    verify,
    /name: production-dist\n\s+path: dist\/\n\s+digest-mismatch: error/,
  );
  assert.doesNotMatch(verify, /run: npm run (check|build)/);
  assert.ok(
    verify.indexOf("uses: actions/download-artifact@") <
      verify.indexOf("run: npm run verify:deployment"),
  );
  assert.doesNotMatch(workflow, /continue-on-error/);
  for (const section of [prepare, validate, build])
    assert.match(section, /timeout-minutes: 20/);
});

test("the required build check rejects failed, skipped, or cancelled validation", () => {
  const build = job("build");
  assert.match(build, /PREPARE_RESULT: \$\{\{ needs.prepare.result \}\}/);
  assert.match(build, /VALIDATE_RESULT: \$\{\{ needs.validate.result \}\}/);
  const guard = build.match(/run: \|\n((?: {10}.+\n)+)/);
  assert.ok(guard, "Keep the aggregate result guard explicit.");
  const script = guard[1].replace(/^ {10}/gm, "");
  for (const prepare of ["success", "failure", "skipped", "cancelled", ""]) {
    for (const validate of ["success", "failure", "skipped", "cancelled", ""]) {
      const result = spawnSync("sh", ["-e", "-c", script], {
        env: {
          ...process.env,
          PREPARE_RESULT: prepare,
          VALIDATE_RESULT: validate,
        },
      });
      assert.ifError(result.error);
      assert.equal(
        result.status === 0,
        prepare === "success" && validate === "success",
        `${prepare}/${validate}`,
      );
    }
  }
});

test("WebKit shards partition the maintained journeys without gaps or duplicates", () => {
  const env = { ...process.env };
  // Listing must return JSON on stdout even when the enclosing browser run
  // has configured its own report file. No browser or preview is launched.
  for (const key of [
    "PLAYWRIGHT_JSON_OUTPUT_FILE",
    "PLAYWRIGHT_JSON_OUTPUT_NAME",
    "PLAYWRIGHT_JSON_OUTPUT_DIR",
  ])
    delete env[key];

  type Suite = {
    suites?: Suite[];
    specs?: { id: string; tests: { projectName: string }[] }[];
  };
  const list = (shard?: string) => {
    const result = spawnSync(
      process.execPath,
      [
        "node_modules/@playwright/test/cli.js",
        "test",
        "--list",
        "--project=webkit",
        "--reporter=json",
        ...(shard ? [`--shard=${shard}`] : []),
      ],
      {
        cwd: new URL("..", import.meta.url),
        env,
        encoding: "utf8",
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout) as Suite & { errors?: unknown[] };
    assert.deepEqual(report.errors ?? [], []);
    const ids: string[] = [];
    const collect = (suite: Suite) => {
      for (const spec of suite.specs ?? [])
        for (const test of spec.tests) {
          assert.equal(test.projectName, "webkit");
          ids.push(spec.id);
        }
      for (const child of suite.suites ?? []) collect(child);
    };
    collect(report);
    assert.ok(ids.length > 0, `Empty journey list for ${shard ?? "all"}.`);
    assert.equal(new Set(ids).size, ids.length);
    return ids;
  };
  const all = list();
  const shards = [...list("1/2"), ...list("2/2")];
  assert.equal(new Set(shards).size, shards.length, "Shard overlap.");
  assert.deepEqual(shards.sort(), all.sort(), "Missing or extra journeys.");
});
