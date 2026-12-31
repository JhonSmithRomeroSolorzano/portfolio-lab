import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { digest, parseRelease, type Release } from "./release";

const files: Record<string, string> = Object.create(null);
async function collect(directory = "") {
  for (const entry of (
    await readdir(`dist/${directory}`, { withFileTypes: true })
  ).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = `${directory}${entry.name}`;
    if (entry.isDirectory()) await collect(`${name}/`);
    else if (!entry.isFile())
      throw new Error(`Non-regular release asset: ${name}.`);
    else if (name !== "release.json")
      files[name] = digest(await readFile(`dist/${name}`));
  }
}
await collect();
const release: Release = {
  version: 1,
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  files,
};
// Refuse output that the deployment verifier cannot represent or validate.
parseRelease(release);
await writeFile("dist/release.json", JSON.stringify(release, null, 2) + "\n");
console.log(`Release manifest: ${Object.keys(files).length} assets.`);
