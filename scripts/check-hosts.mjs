// Fails when any host app calls no longer resolves, or resolves to address visitors cannot reach. Needs network access.
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { externalOrigins } from "./csp.mjs";

// Node 26.14 PRIVATE_RANGES lacks last four ranges below, which Node main adds (copied unchanged):
// https://github.com/nodejs/node/blob/0509017616dbe252e18c560953ca7be3f1dd5171/lib/internal/blocklist.js#L83-L104
const NOT_PUBLIC = new BlockList();
NOT_PUBLIC.addCIDRs([
  ...BlockList.PRIVATE_RANGES,
  "0.0.0.0/8",
  "::/128",
  "100.64.0.0/10",
  "198.18.0.0/15",
]);

const unbracketed = (host) => host.replace(/^\[|\]$/g, "");

/** Why deployed page cannot call `host`, or null: checks every address lookup returns. Regtest runs on this network. */
export async function hostProblem(host, regtest = false) {
  const addresses =
    isIP(unbracketed(host)) !== 0
      ? [unbracketed(host)]
      : await lookup(host, { all: true }).then(
          (answers) => answers.map(({ address }) => address),
          (error) => error,
        );
  // ENOTFOUND is resolver's answer that name does not exist. Anything else says nothing about host.
  if (addresses instanceof Error) {
    return addresses.code === "ENOTFOUND"
      ? `${host} does not exist`
      : `${host} could not be checked (${addresses.code}): try again`;
  }
  const inward = addresses.filter((address) =>
    NOT_PUBLIC.check(address, isIP(address) === 6 ? "ipv6" : "ipv4"),
  );
  return inward.length > 0 && !regtest
    ? `${host} is not a public address (${inward.join(", ")})`
    : null;
}

if (import.meta.main) {
  const origins = Object.values(await externalOrigins()).flat();
  // externalOrigins() loads .env files first.
  const regtest = process.env.NEXT_PUBLIC_NETWORK === "regtest";
  const all = [...new Set(origins.map((origin) => new URL(origin).hostname))].sort();
  // IP address has no name to resolve, and localhost names never reach public DNS: regtest services use both.
  const isLocal = (host) => isIP(unbracketed(host)) !== 0 || /(^|\.)localhost$/.test(host);
  const hosts = regtest ? all.filter((host) => !isLocal(host)) : all;
  const failures = (await Promise.all(hosts.map((host) => hostProblem(host, regtest)))).filter(
    Boolean,
  );
  for (const failure of failures) console.error(`check-hosts: ${failure}`);
  console.log(
    `check-hosts: ${hosts.length - failures.length} of ${hosts.length} hosts pass, ${all.length - hosts.length} local skipped`,
  );
  process.exitCode = failures.length > 0 ? 1 : 0;
}
