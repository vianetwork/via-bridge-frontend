// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const endpoint = vi.hoisted(() => ({ base: "" }));
vi.mock("@/services/endpoints", () => ({
  get API_BASE_URL() {
    return endpoint.base;
  },
}));
const { requestFaucetFunds } = await import("./faucet");

// Faucet that takes request and never answers.
let server: Server;
beforeAll(async () => {
  server = createServer(() => {});
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

it("ends a faucet request that never gets an answer, so the button unlocks", async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(requestFaucetFunds("0xabc", "proof")).rejects.toThrow(
    "The faucet could not be reached. Try again.",
  );
}, 2_000);
