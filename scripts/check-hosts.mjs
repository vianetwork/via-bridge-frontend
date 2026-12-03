// Fails when any host app names no longer resolves in DNS: hard-coded URLs in src and origins in out/_headers.
// Code review cannot see a host that stopped resolving; this check can.
// Needs network access: runs before deploy, not with unit tests.
import { lookup } from "node:dns/promises";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const LOCAL = /^(localhost|0\.0\.0\.0|127\.|[^.]+$)|\.(invalid|example|test|local)$/;

const hosts = new Map();
function collect(text, source) {
  for (const [, host] of text.matchAll(/(?:https?|wss?):\/\/([a-z0-9.-]+\.[a-z]{2,})(?=[:/'"`\s)\]]|$)/gi)) {
    const key = host.toLowerCase();
    if (LOCAL.test(key)) continue;
    if (!hosts.has(key)) hosts.set(key, new Set());
    hosts.get(key).add(source);
  }
}

for (const file of readdirSync("src", { recursive: true })) {
  if (/\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file)) collect(readFileSync(join("src", file), "utf8"), `src/${file}`);
}
if (existsSync("out/_headers")) collect(readFileSync("out/_headers", "utf8"), "out/_headers");

const dead = [];
await Promise.all(
  [...hosts.keys()].map(async (host) => {
    try {
      await lookup(host);
    } catch {
      dead.push(host);
    }
  }),
);

if (dead.length > 0) {
  for (const host of dead.sort()) console.error(`check-hosts: ${host} does not resolve (${[...hosts.get(host)].join(", ")})`);
  process.exit(1);
}
console.log(`check-hosts: ${hosts.size} hosts resolve`);
