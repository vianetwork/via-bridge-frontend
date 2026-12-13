import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { BridgePage } from "./bridge-page";
import { bitcoinTransactionStatus } from "@/services/bitcoin/esplora";
import { BitcoinNetwork } from "@/services/bitcoin/types";

vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_NETWORK", "regtest");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:3001");
  vi.stubEnv("NEXT_PUBLIC_WALLETCONNECT_ID", "test");
});

it.each(["bitcoin", "ethereum"] as const)("keeps the %s form off regtest", (bridge) => {
  const page = renderToStaticMarkup(
    <BridgePage bridge={bridge}>
      <form />
    </BridgePage>,
  );
  expect(page).toContain("This route is not configured for this build");
  expect(page).toContain("disabled");
  expect(page).not.toContain("<form");
});

it("never treats an unconfigured Bitcoin API as a missing transaction", async () => {
  await expect(bitcoinTransactionStatus("ab".repeat(32), BitcoinNetwork.REGTEST)).rejects.toThrow(
    "No Bitcoin API",
  );
});
