import { lookup } from "node:dns/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostProblem } from "./check-hosts.mjs";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
const answers = (...addresses) =>
  vi.mocked(lookup).mockResolvedValue(addresses.map((address) => ({ address })));

describe("hostProblem", () => {
  beforeEach(() => {
    vi.mocked(lookup).mockReset();
  });

  it.each([
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "127.0.0.1",
    "169.254.1.1",
    "0.0.0.0",
    "100.64.0.1",
    "198.18.0.1",
    "[::1]",
    "[::]",
    "[fe80::1]",
    "[fd00::1]",
    "[::ffff:a00:1]",
  ])("refuses the private or link-local address %s", async (host) =>
    expect(await hostProblem(host)).toMatch(/is not a public address/),
  );

  it("checks every address a lookup returns", async () => {
    answers("104.18.0.1", "10.0.0.1");
    expect(await hostProblem("10.0.0.1.nip.io")).toBe(
      "10.0.0.1.nip.io is not a public address (10.0.0.1)",
    );
  });

  it("accepts a name whose addresses are all public", async () => {
    answers("104.18.0.1", "2606:4700::1");
    expect(await hostProblem("rpc.testnet.vianetwork.xyz")).toBeNull();
  });

  it("reports a name that does not exist", async () => {
    vi.mocked(lookup).mockRejectedValue(Object.assign(new Error("nope"), { code: "ENOTFOUND" }));
    expect(await hostProblem("bridge.test")).toBe("bridge.test does not exist");
  });

  it("accepts a regtest name that resolves to this network", async () => {
    answers("192.168.1.5");
    expect(await hostProblem("devbox.lan", true)).toBeNull();
  });
});
