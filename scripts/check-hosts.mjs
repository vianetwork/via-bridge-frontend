// Fails when any host called by app no longer resolves. Needs network access.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { externalOrigins } from "./csp.mjs";

const origins = Object.values(await externalOrigins()).flat();
const all = [...new Set(origins.map((origin) => new URL(origin).hostname))].sort();
// IP address has no name to resolve, and localhost names never reach public DNS: regtest services use both.
const isLocal = (host) => isIP(host.replace(/^\[|\]$/g, "")) !== 0 || /(^|\.)localhost$/.test(host);
const hosts = all.filter((host) => !isLocal(host));

const failures = (await Promise.all(hosts.map((host) => lookup(host).then(
  () => null,
  // ENOTFOUND is resolver's answer that name does not exist. Anything else says nothing about host.
  (error) => error.code === "ENOTFOUND" ? `${host} does not exist` : `${host} could not be checked (${error.code}): try again`,
)))).filter(Boolean);

for (const failure of failures) console.error(`check-hosts: ${failure}`);
const skipped = all.length - hosts.length;
console.log(`check-hosts: ${hosts.length - failures.length} of ${hosts.length} hosts resolve, ${skipped} local skipped`);
process.exitCode = failures.length > 0 ? 1 : 0;
