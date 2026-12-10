// Adapted from Deno std abortablePromise (`Promise.withResolvers` replaced by executor: this build's browsers lack it).
// Late result stays observed through race, and listener goes on settle:
// https://github.com/denoland/std/blob/f834d0223364361169314833e3c7a8f62ce11d58/async/abortable.ts#L126-L137
export function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort!: () => void;
  const promise = new Promise<never>((_, reject) => (abort = () => reject(signal.reason)));
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  return Promise.race([promise, p]).finally(() => signal.removeEventListener("abort", abort));
}
