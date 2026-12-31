import { createServer } from "node:http";
import { createRunner } from "./execute.js";
import { fixture, restricted } from "../data/demo.js";
export function makeServer({
  finance,
  east,
  aliases = {},
  audit = () => {},
  capacity = 20,
  workers = 2,
}) {
  if (
    !finance ||
    !east ||
    finance === east ||
    finance.length < 24 ||
    east.length < 24
  )
    throw Error("请使用不同的长令牌");
  const sessions = new Map([
    ["Bearer " + finance, fixture()],
    ["Bearer " + east, restricted()],
  ]);
  const run = createRunner("DEMO", aliases);
  let busy = 0;
  const wait = [];
  function drain() {
    while (busy < workers && wait.length) {
      const job = wait.shift();
      busy++;
      job().finally(() => {
        busy--;
        drain();
      });
    }
  }
  const server = createServer(async (req, res) => {
    const start = performance.now();
    function send(code, value) {
      res.writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    }
    if (req.method !== "POST" || req.url !== "/v1/billing")
      return send(404, { error: "NOT_FOUND" });
    const key = req.headers.authorization;
    if (!sessions.has(key)) return send(401, { error: "AUTH" });
    let query;
    try {
      let data = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 1024) return send(413, { error: "SIZE" });
      }
      const value = JSON.parse(data);
      if (
        !value ||
        Object.keys(value).length !== 1 ||
        typeof value.query !== "string" ||
        !value.query.trim() ||
        value.query.length > 160
      )
        throw Error();
      query = value.query;
    } catch {
      return send(400, { error: "QUERY_ONLY" });
    }
    if (busy + wait.length >= capacity) return send(429, { error: "FULL" });
    wait.push(async () => {
      if (res.destroyed) return;
      const queueMs = Math.round(performance.now() - start);
      if (queueMs > 30000) return send(503, { error: "WAIT_TIMEOUT" });
      try {
        const { text, requestId, ms, result } = await run(query, () =>
          sessions.get(key),
        );
        const event = { requestId, queueMs, ms, status: result.status };
        audit(event);
        send(
          result.status === "ERROR"
            ? 503
            : result.status === "DENIED"
              ? 403
              : 200,
          { ...event, text },
        );
      } catch {
        send(503, { error: "SERVICE" });
      }
    });
    drain();
  });
  server.requestTimeout = 10000;
  return server;
}
