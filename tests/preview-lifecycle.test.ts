import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { preview, type PreviewServer } from "vite";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "portfolio-preview-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "dist"));
  await writeFile(
    join(root, "dist/index.html"),
    "<title>Preview fixture</title>",
  );
  return root;
}

test("failed preview startup releases its resources without closing the occupied port", async (t) => {
  const root = await fixture(t);
  const blocker = createServer();
  blocker.listen(0, "127.0.0.1");
  await once(blocker, "listening");
  t.after(() => new Promise<void>((resolve) => blocker.close(() => resolve())));
  const port = (blocker.address() as AddressInfo).port;
  const before = process.rawListeners("SIGTERM");
  let owned: PreviewServer | undefined;
  let closures = 0;
  // Also clean up a failing dependency regression, so it cannot leak into tests.
  t.after(async () => {
    await owned?.close();
  });
  await assert.rejects(
    preview({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [
        {
          name: "portfolio-preview-ownership",
          configurePreviewServer(server) {
            owned = server;
          },
          closePreviewServer() {
            closures++;
          },
        },
      ],
      preview: { host: "127.0.0.1", port, strictPort: true },
    }),
    new RegExp(`Port ${port} is already in use`),
  );
  assert.equal(
    closures,
    1,
    "A rejected startup has no returned handle to clean up.",
  );
  assert.deepEqual(process.rawListeners("SIGTERM"), before);
  assert.equal(
    blocker.listening,
    true,
    "The unrelated server still owns its port.",
  );
  assert.equal((blocker.address() as AddressInfo).port, port);
});

test("closing a preview releases plugin and process resources after serving the build", async (t) => {
  const root = await fixture(t);
  const before = process.rawListeners("SIGTERM");
  let closures = 0;
  const server = await preview({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [
      {
        name: "portfolio-preview-close",
        closePreviewServer() {
          closures++;
        },
      },
    ],
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  t.after(() => server.close());
  const port = (server.httpServer.address() as AddressInfo).port;
  const response = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Preview fixture/);
  assert.equal(closures, 0);
  await server.close();
  assert.equal(server.httpServer.listening, false);
  assert.equal(closures, 1);
  assert.deepEqual(process.rawListeners("SIGTERM"), before);
});
