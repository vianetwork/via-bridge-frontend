import { describe, expect, it } from "vitest";
import { abortable } from "./abortable";

describe("abortable", () => {
  it("ends the wait on abort, and a late answer changes nothing", async () => {
    let answer!: (value: string) => void;
    const download = new Promise<string>((resolve) => (answer = resolve));
    const cancel = new AbortController();
    const wait = abortable(download, cancel.signal);
    cancel.abort(new DOMException("Cancelled", "AbortError"));
    await expect(wait).rejects.toMatchObject({ name: "AbortError" });
    answer("module");
    await expect(wait).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps a late failure observed: no unhandled rejection after abort", async () => {
    let fail!: (error: Error) => void;
    const download = new Promise<string>((_, reject) => (fail = reject));
    const cancel = new AbortController();
    const wait = abortable(download, cancel.signal);
    cancel.abort();
    await expect(wait).rejects.toBeDefined();
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    fail(new Error("chunk failed"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", record);
    expect(unhandled).toEqual([]);
  });

  it("passes the answer through when nothing aborts", async () => {
    await expect(abortable(Promise.resolve("module"), new AbortController().signal)).resolves.toBe(
      "module",
    );
  });
});
