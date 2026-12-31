import { createHash } from "node:crypto";

export type Release = {
  version: 1;
  source: string;
  files: Record<string, string>;
};
export const privatePreview =
  "https://jhon-romero-portfolio-lab.jhoninho09.chatgpt.site";
export const digest = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

/** Recognize the observed origin-aware loader, with only request IDs varying. */
function isOriginAwareChallenge(code: string): boolean {
  const parameters = code.match(
    /window\.__CF\$cv\$params=\{r:'([a-f0-9]{16})',t:'([A-Za-z0-9+/]{1,64}={0,2})'\};/,
  );
  if (!parameters) return false;
  const [, ray, timestamp] = parameters;
  return (
    code ===
    "(function(){function c(){var b=a.contentDocument||(a.contentWindow&&a.contentWindow.document);" +
      "if(b){var d=b.createElement('script');" +
      `d.innerHTML="window.__CF$cv$params={r:'${ray}',t:'${timestamp}'};` +
      "var l=window.parent.location,o;try{o=new URL(l.origin).origin}catch(e){try{o=new URL(new URL(l.href).origin).origin}catch(e){o=''}}" +
      `var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=${ray}',a=document.createElement('script');` +
      "a.src=o?new URL(u,o).href:u;document.getElementsByTagName('head')[0].appendChild(a);\";" +
      "b.getElementsByTagName('head')[0].appendChild(d)}}" +
      "if(document.body){var a=document.createElement('iframe');a.height=1;a.width=1;a.style.position='absolute';a.style.top=0;a.style.left=0;a.style.border='none';a.style.visibility='hidden';document.body.appendChild(a);" +
      "if('loading'!==document.readyState)c();else if(window.addEventListener)document.addEventListener('DOMContentLoaded',c);" +
      "else{var e=document.onreadystatechange||function(){};document.onreadystatechange=function(b){e(b);'loading'!==document.readyState&&(document.onreadystatechange=e,c())}}}})();"
  );
}

/** Sites adds this Cloudflare challenge immediately before the closing body. */
function withoutSitesChallenge(data: Uint8Array): Uint8Array {
  // Map each byte to one code unit while matching the ASCII loader. Decoding
  // UTF-8 here would strip a leading BOM and replace malformed sequences.
  const html = Buffer.from(data)
    .toString("latin1")
    .replace(
      /<script>((?:(?!<\/script>)[\s\S])*)<\/script>(?=[ \t\n\f\r]*<\/body>)/,
      (script: string, code: string) =>
        isOriginAwareChallenge(code) ? "" : script,
    );
  return Buffer.from(html, "latin1");
}
export function parseRelease(value: unknown): Release {
  const data = value as Release;
  if (
    data?.version !== 1 ||
    typeof data.source !== "string" ||
    !/^[a-f0-9]{40}$/.test(data.source) ||
    !data.files ||
    typeof data.files !== "object" ||
    Array.isArray(data.files)
  )
    throw new Error("Invalid release manifest.");
  const files = Object.entries(data.files);
  if (
    !files.length ||
    files.length > 100 ||
    !data.files["index.html"] ||
    !files.some(([name]) => name.endsWith(".js"))
  )
    throw new Error("Incomplete release manifest.");
  for (const [name, hash] of files) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(name) ||
      // Both artifact uploads exclude dot-prefixed files and directories.
      name.split("/").some((part) => !part || part.startsWith(".")) ||
      typeof hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(hash)
    )
      throw new Error("Invalid release asset.");
  }
  return data;
}

/** Compare against a trusted build artifact, never just the remote manifest's claims. */
export async function verifyRelease(
  base: URL,
  expected: Release,
  token?: string,
): Promise<Release> {
  if (token && base.origin !== privatePreview)
    throw new Error("Private credentials cannot be sent to this origin.");
  if (!["https:", "http:"].includes(base.protocol))
    throw new Error("Expected an HTTP(S) deployment.");
  const trusted = parseRelease(expected);
  const source = trusted.source;
  const files = Object.entries(trusted.files);
  const headers: Record<string, string> = { "Cache-Control": "no-cache" };
  if (token) headers["OAI-Sites-Authorization"] = `Bearer ${token}`;
  async function read(path: string) {
    // Verify the canonical entry route without following the host's index redirect.
    const url = new URL(path === "index.html" ? "./" : path, base);
    const transportFailure = (error: unknown): never => {
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? "timed out"
          : "failed";
      // Do not forward transport messages/causes, credentials, or URL queries.
      throw new Error(
        `Deployment request ${reason} for ${url.origin}${url.pathname}.`,
      );
    };
    const result = await fetch(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    }).catch(transportFailure);
    if (!result.ok)
      throw new Error(`Deployment returned HTTP ${result.status} for ${path}.`);
    return new Uint8Array(await result.arrayBuffer().catch(transportFailure));
  }
  const manifest = parseRelease(
    JSON.parse(new TextDecoder().decode(await read("release.json"))),
  );
  if (manifest.source !== source)
    throw new Error(
      `Deployment is serving a different source commit: ${manifest.source}.`,
    );
  if (
    Object.keys(manifest.files).length !== files.length ||
    files.some(([path, hash]) => manifest.files[path] !== hash)
  )
    throw new Error(
      "Deployment manifest does not match the trusted build artifact.",
    );
  for (const [path, hash] of files) {
    const data = await read(path);
    const content =
      base.origin === privatePreview && path === "index.html"
        ? withoutSitesChallenge(data)
        : data;
    if (digest(content) !== hash)
      throw new Error(`Deployed asset does not match release: ${path}.`);
  }
  return manifest;
}
