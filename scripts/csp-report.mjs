const directives =
  /^(?:(?:script|style)-src(?:-elem|-attr)?|(?:default|connect|font|frame|img|manifest|media|object|worker)-src|frame-ancestors|base-uri|form-action)$/;

// Reports are public input. Keep only known page paths and discard URL credentials, queries and fragments.
function sanitize(report, origin) {
  const directive =
    report?.effectiveDirective ?? report?.["effective-directive"] ?? report?.["violated-directive"];
  const source = report?.documentURL ?? report?.["document-uri"];
  const document = typeof source === "string" && URL.parse(source);
  const blocked = report?.blockedURL ?? report?.["blocked-uri"];
  if (
    typeof directive !== "string" ||
    !directives.test(directive) ||
    document?.origin !== origin ||
    (blocked !== null && blocked !== undefined && typeof blocked !== "string")
  )
    return;
  const url = typeof blocked === "string" && URL.parse(blocked);
  const labels = ["inline", "eval", "wasm-eval", "blob", "data"];
  let blockedOrigin = labels.includes(blocked) ? blocked : null;
  if (url && ["http:", "https:", "ws:", "wss:"].includes(url.protocol)) blockedOrigin = url.origin;
  const documentPath = ["/", "/bitcoin-bridge", "/ethereum-bridge", "/faucet"].includes(
    document.pathname,
  )
    ? document.pathname
    : null;
  return { directive, blockedOrigin, documentPath };
}

const worker = {
  async fetch(request) {
    const { pathname, origin } = new URL(request.url);
    if (pathname !== "/csp-report") return new Response(null, { status: 404 });
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const type = request.headers.get("content-type")?.split(";")[0].trim();
    if (type !== "application/csp-report" && type !== "application/reports+json")
      return new Response(null, { status: 415 });
    const limit = 32 * 1024;
    if (Number(request.headers.get("content-length")) > limit)
      return new Response(null, { status: 413 });
    const buffer = new Uint8Array(limit);
    let size = 0;
    for await (const chunk of request.body ?? []) {
      if (size + chunk.length > limit) return new Response(null, { status: 413 });
      buffer.set(chunk, size);
      size += chunk.length;
    }
    const data = await new Response(buffer.subarray(0, size)).json().catch(() => null);
    const reports = [];
    if (type === "application/csp-report") reports.push(sanitize(data?.["csp-report"], origin));
    else if (Array.isArray(data)) {
      for (const item of data)
        if (item?.type === "csp-violation") reports.push(sanitize(item.body, origin));
    }
    const valid = reports.filter(Boolean);
    if (valid.length) console.log({ reports: valid });
    return new Response(null, { status: 204 });
  },
};

export default worker;
