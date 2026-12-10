// Finishes static export: `node scripts/postbuild.mjs [dir]`, default out.
// Removes faucet page when faucet is off, then writes _headers.
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { externalOrigins, headersFile } from "./csp.mjs";

const out = process.argv[2] ?? "out";
const read = (file) => readFileSync(join(out, file), "utf8");
// Loads .env files `next build` used.
const origins = await externalOrigins();

// Next exports page calling notFound() as 200 page with 404 content: without its files, Workers answers 404.
if (process.env.NEXT_PUBLIC_ENABLE_FAUCET !== "true") {
  for (const file of ["faucet.html", "faucet.txt", "faucet"])
    rmSync(join(out, file), { recursive: true, force: true });
}

// Cloudflare serves foo.html at /foo and index.html at /.
const pages = readdirSync(out, { recursive: true })
  // _not-found.html is Next's copy of 404.html: /_not-found keeps "/*" policy.
  .filter(
    (file) =>
      file.endsWith(".html") &&
      !file.startsWith("_next/") &&
      !["404.html", "_not-found.html"].includes(file),
  )
  .map((file) => [`/${file.replace(/\.html$/, "").replace(/(^|\/)index$/, "$1")}`, read(file)]);

writeFileSync(
  join(out, "_headers"),
  headersFile({ "/*": read("404.html"), ...Object.fromEntries(pages) }, origins),
);
console.log(`postbuild: wrote ${out}/_headers for ${pages.length} pages`);
