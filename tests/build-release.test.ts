import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { digest, parseRelease, verifyRelease } from "../scripts/release";

const execute = promisify(execFile);
const repository = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(
  new URL("../scripts/build-release.ts", import.meta.url),
);

async function buildManifest(directory: string) {
  const gitDirectory = (
    await execute("git", ["rev-parse", "--absolute-git-dir"], {
      cwd: repository,
      encoding: "utf8",
    })
  ).stdout.trim();
  return execute(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), script],
    {
      cwd: directory,
      env: { ...process.env, GIT_DIR: gitDirectory, GIT_WORK_TREE: repository },
      timeout: 10_000,
    },
  );
}

test("the manifest covers every regular build file and excludes only itself", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-manifest-files-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const assets = {
    "index.html": Buffer.from("<html><body>portfolio</body></html>"),
    "assets/app.js": Buffer.from("console.log('portfolio')"),
    "assets/image.PNG": Buffer.from([137, 80, 78, 71, 0, 255]),
    "assets/image.avif": Buffer.from([0, 0, 0, 32, 102, 116, 121, 112]),
    "assets/v1.2/app.min.js": Buffer.from("export default 1"),
    "assets/worker.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]),
    "data/release.json": Buffer.from('{"label":"nested asset"}'),
    "downloads/LICENSE": Buffer.from("Original artwork license fixture"),
  };
  for (const [path, bytes] of Object.entries(assets)) {
    await mkdir(dirname(join(directory, "dist", path)), { recursive: true });
    await writeFile(join(directory, "dist", path), bytes);
  }
  await writeFile(join(directory, "dist/release.json"), "stale manifest");
  await buildManifest(directory);
  const manifestPath = join(directory, "dist/release.json");
  const first = await readFile(manifestPath, "utf8");
  const release = parseRelease(JSON.parse(first));
  assert.deepEqual(
    release.files,
    Object.fromEntries(
      Object.entries(assets).map(([path, bytes]) => [path, digest(bytes)]),
    ),
  );
  await buildManifest(directory);
  assert.equal(await readFile(manifestPath, "utf8"), first);
});

test("the manifest builder refuses symbolic links", async (t) => {
  for (const kind of ["file link", "directory link"]) {
    await t.test(kind, async () => {
      const directory = await mkdtemp(
        join(tmpdir(), "portfolio-manifest-invalid-"),
      );
      t.after(() => rm(directory, { recursive: true, force: true }));
      const dist = join(directory, "dist");
      await mkdir(dist);
      await writeFile(join(dist, "index.html"), "<html></html>");
      await writeFile(join(dist, "app.js"), "export default 1");
      if (kind === "file link") {
        await writeFile(join(directory, "external.js"), "external bytes");
        await symlink("../external.js", join(dist, "linked.js"));
      } else {
        await mkdir(join(directory, "external"));
        await writeFile(
          join(directory, "external", "file.js"),
          "external bytes",
        );
        await symlink("../external", join(dist, "linked"), "dir");
      }
      await assert.rejects(
        buildManifest(directory),
        /Non-regular release asset/,
      );
      await assert.rejects(readFile(join(dist, "release.json")), {
        code: "ENOENT",
      });
    });
  }
});

test("builds refuse invalid paths and hidden assets excluded from uploads", async (t) => {
  for (const path of [
    "__proto__",
    "image with spaces.png",
    "images/.draft.png",
    "images/.draft/photo.png",
  ]) {
    await t.test(path, async () => {
      const directory = await mkdtemp(
        join(tmpdir(), "portfolio-invalid-path-"),
      );
      t.after(() => rm(directory, { recursive: true, force: true }));
      const dist = join(directory, "dist");
      await mkdir(dirname(join(dist, path)), { recursive: true });
      await writeFile(join(dist, "index.html"), "<html></html>");
      await writeFile(join(dist, "app.js"), "export default 1");
      await writeFile(join(dist, path), "unpublished");
      await assert.rejects(buildManifest(directory), /Invalid release asset/);
      await assert.rejects(readFile(join(dist, "release.json")), {
        code: "ENOENT",
      });
    });
  }
});

test("the built manifest verifies résumé PDF bytes independently of the text download", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "portfolio-manifest-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const pdfPath = "resume/jhon-smith-romero-resume.pdf";
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.7\n%"),
    Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]),
    Buffer.from("\nfixture bytes\n%%EOF\n"),
  ]);
  const assets: Record<string, string | Buffer> = {
    "index.html": "<html><body>portfolio</body></html>",
    "assets/app.js": "console.log('portfolio')",
    "resume/jhon-smith-romero-resume.txt": "Verified résumé text",
    [pdfPath]: pdf,
  };
  for (const path of ["assets", "resume"])
    await mkdir(join(directory, "dist", path), { recursive: true });
  for (const [path, bytes] of Object.entries(assets))
    await writeFile(join(directory, "dist", path), bytes);
  // Point Git at the real source checkout while the builder reads fixture dist/.
  const git = (args: string[]) =>
    execute("git", args, { cwd: repository, encoding: "utf8" });
  const gitDirectory = (
    await git(["rev-parse", "--absolute-git-dir"])
  ).stdout.trim();
  const source = (await git(["rev-parse", "HEAD"])).stdout.trim();
  await execute(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), script],
    {
      cwd: directory,
      env: { ...process.env, GIT_DIR: gitDirectory, GIT_WORK_TREE: repository },
      timeout: 10_000,
    },
  );
  const release = parseRelease(
    JSON.parse(await readFile(join(directory, "dist/release.json"), "utf8")),
  );
  assert.equal(release.source, source);
  assert.equal(release.files[pdfPath], digest(pdf));
  assert.deepEqual(
    release.files,
    Object.fromEntries(
      Object.entries(assets).map(([path, bytes]) => [path, digest(bytes)]),
    ),
  );

  let servedPdf: Buffer | undefined = pdf;
  const server = createServer((req, res) => {
    const path = req.url === "/" ? "index.html" : req.url!.slice(1);
    const bytes =
      path === "release.json"
        ? JSON.stringify(release)
        : path === pdfPath
          ? servedPdf
          : assets[path];
    res.statusCode = bytes === undefined ? 404 : 200;
    res.end(bytes);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = new URL(`http://127.0.0.1:${address.port}/`);
  assert.deepEqual(await verifyRelease(url, release), release);
  servedPdf = Buffer.from(pdf);
  servedPdf[15] ^= 1;
  await assert.rejects(
    verifyRelease(url, release),
    /does not match release: resume\/jhon-smith-romero-resume\.pdf/,
  );
  servedPdf = undefined;
  await assert.rejects(verifyRelease(url, release), /404/);
});
