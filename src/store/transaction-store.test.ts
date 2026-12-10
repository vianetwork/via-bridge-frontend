// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedRowsOf, useTransactionStore } from "./transaction-store";

vi.hoisted(() =>
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  }),
);

const OLD = `0x${"aa".repeat(32)}`;
const NEW = `0x${"bb".repeat(32)}`;
const LATER = `0x${"cc".repeat(32)}`;
const SENDER = `0x${"11".repeat(20)}`;
const VIA = 25223;
const row = {
  type: "withdraw",
  chainId: VIA,
  hash: OLD,
  from: SENDER,
  amount: "1",
  symbol: "USDC",
} as const;
const store = () => useTransactionStore.getState();
const hashes = () => store().saved.map(({ hash }) => hash);
const keys = () =>
  Object.keys(localStorage).filter((key) => key.startsWith("via-bridge.history.v1:"));
/** What next page load reads. */
const reload = () => {
  useTransactionStore.setState({ saved: [], loaded: false });
  store().load();
};

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  useTransactionStore.setState({ saved: [], loaded: false });
});

describe("saved transfers", () => {
  it("lists a hash once, however often it is recorded", () => {
    store().add(row);
    store().add({ ...row, hash: OLD.toUpperCase().replace("0X", "0x") });
    reload();
    expect(hashes()).toEqual([OLD]);
  });

  it("moves a sped-up transfer to its new hash in one saved row, also after reload", () => {
    const rows = savedRowsOf(VIA, (hash) => ({ ...row, hash }));
    rows.add(OLD);
    rows.move(OLD, NEW);
    reload();
    expect(hashes()).toEqual([NEW]);
    expect(keys()).toHaveLength(1);
  });

  it("counts a move as saved when the history watcher moved the row first", () => {
    const rows = savedRowsOf(VIA, (hash) => ({ ...row, hash }));
    rows.add(OLD);
    store().update(VIA, OLD, { hash: NEW });
    expect(rows.move(OLD, NEW)).toBe(true);
  });

  it("reports a move storage refused as not saved", () => {
    const rows = savedRowsOf(VIA, (hash) => ({ ...row, hash }));
    rows.add(OLD);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    expect(rows.move(OLD, NEW)).toBe(false);
  });

  it("does not write back a row another tab removed meanwhile", () => {
    store().add(row);
    localStorage.removeItem(keys()[0]);
    store().update(VIA, OLD, { hash: NEW });
    expect(hashes()).toEqual([]);
    reload();
    expect(hashes()).toEqual([]);
  });

  it("does not write back a saved row another tab removed after an update was refused", () => {
    store().add(row);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    store().update(VIA, OLD, { hash: NEW });
    localStorage.removeItem(keys()[0]);
    store().update(VIA, NEW, { hash: LATER });
    reload();
    expect(hashes()).toEqual([]);
  });

  it("keeps a saved row when reading it back throws", () => {
    store().add(row);
    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    store().update(VIA, OLD, { hash: NEW });
    reload();
    expect(hashes()).toEqual([NEW]);
  });

  it("keeps a row storage refused to save when the page reads storage again", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    store().add(row);
    store().load();
    expect(hashes()).toEqual([OLD]);
  });

  it("keeps a row storage refused to save when it is updated, and saves it once storage accepts", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    store().add(row);
    setItem.mockRestore();
    store().update(VIA, OLD, { hash: NEW });
    reload();
    expect(hashes()).toEqual([NEW]);
  });

  it("keeps the hash another tab moved the row to when a late read of the old hash arrives", () => {
    store().add(row);
    const key = keys()[0];
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), hash: NEW }),
    );
    store().update(VIA, OLD, { hash: LATER });
    reload();
    expect(hashes()).toEqual([NEW]);
  });

  it("keeps the row another tab moved to a newer hash when the old hash is known to have failed", () => {
    store().add(row);
    const key = keys()[0];
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), hash: NEW }),
    );
    store().remove(VIA, OLD);
    reload();
    expect(hashes()).toEqual([NEW]);
  });

  it("keeps a field a newer build saved when this build updates the row", () => {
    store().add(row);
    const key = keys()[0];
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), input: "0x1234" }),
    );
    store().update(VIA, OLD, { hash: NEW });
    expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ hash: NEW, input: "0x1234" });
  });

  it("keeps rows that two tabs saved at the same time", () => {
    store().add(row);
    // Second tab, which had not seen the first row, saves its own.
    useTransactionStore.setState({ saved: [] });
    store().add({ ...row, hash: NEW });
    reload();
    expect(hashes().sort()).toEqual([OLD, NEW]);
  });

  it("forgets a row only when the backend reports it with a status this build knows", () => {
    store().add(row);
    store().dropReported([{ txHash: OLD, status: "Unknown" }]);
    expect(hashes()).toEqual([OLD]);
    store().dropReported([
      { txHash: OLD.toUpperCase().replace("0X", "0x"), status: "ExecutedOnL2" },
    ]);
    reload();
    expect(hashes()).toEqual([]);
  });

  it.each([
    ["no JSON", "not json"],
    [
      "a claim with a Bitcoin hash",
      JSON.stringify({ ...row, type: "claim", chainId: undefined, hash: "ab".repeat(32), id: "x" }),
    ],
    [
      "a timestamp no date holds",
      JSON.stringify({ ...row, id: `${VIA}:${NEW}`, hash: NEW, timestamp: 8_640_000_000_000_001 }),
    ],
    [
      "a row filed under another row's key",
      JSON.stringify({ ...row, id: `${VIA}:${OLD}`, timestamp: 1 }),
    ],
  ])("drops a saved value with %s, and only that one", (_name, value) => {
    store().add(row);
    localStorage.setItem(`via-bridge.history.v1:testnet4:${VIA}:${NEW}`, value);
    reload();
    expect(hashes()).toEqual([OLD]);
  });

  it("still finishes loading when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    store().load();
    expect(store().loaded).toBe(true);
  });
});
