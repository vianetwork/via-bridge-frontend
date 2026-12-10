// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserRejectedRequestError } from "viem";
import { NETWORKS } from "@/lib/networks";
import { NoHashError, TransferUnconfirmedError } from "@/services/bridge/sent-transfer";
import { useTransfer, type TransferRun } from "./use-transfer";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Transfer = ReturnType<typeof useTransfer<{ amount: string }, string>>;
let root: Root | undefined;
let transfer: Transfer;

function Probe({
  run,
  onRender,
}: {
  run: (variables: { amount: string }, transfer: TransferRun) => Promise<string>;
  onRender: (transfer: Transfer) => void;
}) {
  onRender(useTransfer(run));
  return null;
}

async function mount(
  run: (variables: { amount: string }, transfer: TransferRun) => Promise<string>,
) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root?.render(
      <QueryClientProvider client={new QueryClient()}>
        <Probe run={run} onRender={(current) => (transfer = current)} />
      </QueryClientProvider>,
    ),
  );
}

/** Runs action. Its effect is then awaited with `shows`, never assumed after fixed wait. */
const settled = (action: () => void) => act(async () => action());
/** Waits inside React's act until hook shows what is expected. */
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));
const submit = (amount: string) => settled(() => transfer.submit({ amount }));

/** Transfer test moves along by hand. */
function controlled() {
  let finish!: (hash: string) => void;
  let fail!: (error: unknown) => void;
  let current!: TransferRun;
  const run = (_variables: { amount: string }, transfer: TransferRun) => {
    current = transfer;
    return new Promise<string>((resolve, reject) => {
      finish = resolve;
      fail = reject;
      transfer.signal.addEventListener("abort", () => reject(transfer.signal.reason));
    });
  };
  return {
    run,
    finish: (hash: string) => settled(() => finish(hash)),
    fail: (error: unknown) => settled(() => fail(error)),
    report: (step: Parameters<TransferRun["report"]>[0]) => settled(() => current.report(step)),
    /** Reports step without waiting for render, as wallet prompt does. */
    reportNow: (step: Parameters<TransferRun["report"]>[0]) => current.report(step),
  };
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("useTransfer", () => {
  it("offers Cancel only until the wallet is prompted", async () => {
    const flow = controlled();
    await mount(flow.run);
    await shows(() => expect(transfer.canCancel).toBe(false));
    await submit("1");
    await shows(() => expect([transfer.step, transfer.canCancel]).toEqual(["Preparing", true]));
    await flow.report("SigningTransfer");
    await shows(() =>
      expect([transfer.step, transfer.canCancel]).toEqual(["SigningTransfer", false]),
    );
    await flow.report("Broadcasting");
    await shows(() => expect(transfer.canCancel).toBe(false));
    await flow.finish("0xhash");
    await shows(() => expect([transfer.isPending, transfer.result]).toEqual([false, "0xhash"]));
  });

  it("ignores Cancel pressed in the same turn the wallet is prompted, and shows the sent transfer", async () => {
    const flow = controlled();
    await mount(flow.run);
    await submit("1");
    await settled(() => {
      flow.reportNow("SigningTransfer");
      transfer.cancel();
    });
    await flow.fail(new TransferUnconfirmedError("0xhash", new Error("receipt timed out")));
    await shows(() => expect(transfer.error).toBeInstanceOf(TransferUnconfirmedError));
  });

  it("starts one transfer when submit is pressed twice in a row", async () => {
    let runs = 0;
    await mount(() => new Promise<string>(() => void runs++));
    await settled(() => {
      transfer.submit({ amount: "1" });
      transfer.submit({ amount: "1" });
    });
    await shows(() => expect(runs).toBe(1));
  });

  it("starts nothing again after the wallet gave no hash, until the form is reset", async () => {
    let runs = 0;
    await mount(async () => {
      runs++;
      throw new NoHashError(NETWORKS.testnet4.ethereum, new Error("connection closed"));
    });
    await submit("1");
    await shows(() => expect([transfer.blocked, runs]).toEqual([true, 1]));
    await submit("1");
    expect(runs).toBe(1);
    await settled(() => transfer.reset());
    await shows(() => expect(transfer.blocked).toBe(false));
    await submit("1");
    await shows(() => expect(runs).toBe(2));
  });

  it("keeps what was submitted, whatever the form holds later", async () => {
    const flow = controlled();
    await mount(flow.run);
    await shows(() => expect(transfer.submitted).toBeUndefined());
    await submit("1");
    await shows(() => expect(transfer.submitted).toEqual({ amount: "1" }));
  });

  it("keeps its review when the form is reset while it runs", async () => {
    const chain = controlled();
    await mount(chain.run);
    await submit("1");
    await shows(() => expect(transfer.isPending).toBe(true));
    await settled(() => transfer.reset());
    expect(transfer.submitted).toEqual({ amount: "1" });
    expect(transfer.isPending).toBe(true);
  });

  it("ends without an error when the person cancels", async () => {
    const flow = controlled();
    await mount(flow.run);
    await submit("1");
    await settled(() => transfer.cancel());
    await shows(() =>
      expect([transfer.isPending, transfer.error, transfer.errorMessage]).toEqual([
        false,
        null,
        null,
      ]),
    );
  });

  it("ends as cancelled, not as failed, when a read fails after Cancel", async () => {
    let fail!: (error: unknown) => void;
    await mount(() => new Promise<string>((_resolve, reject) => (fail = reject)));
    await submit("1");
    await settled(() => transfer.cancel());
    await settled(() => fail(new Error("RPC unavailable")));
    await shows(() => expect([transfer.isPending, transfer.errorMessage]).toEqual([false, null]));
  });

  it("ends without an error when the person rejects in the wallet", async () => {
    const flow = controlled();
    await mount(flow.run);
    await submit("1");
    await flow.fail(new UserRejectedRequestError(new Error("User rejected the request.")));
    await shows(() => expect([transfer.isPending, transfer.errorMessage]).toEqual([false, null]));
  });

  it("reports one error for a failed transfer, and starts the next one from Preparing", async () => {
    const flow = controlled();
    await mount(flow.run);
    await submit("1");
    await flow.report("SigningTransfer");
    await flow.fail(new Error("The transaction failed on the network."));
    await shows(() => expect(transfer.errorMessage).toBe("The transaction failed on the network."));
    await submit("2");
    await shows(() =>
      expect([transfer.step, transfer.errorMessage, transfer.submitted]).toEqual([
        "Preparing",
        null,
        { amount: "2" },
      ]),
    );
  });
});
