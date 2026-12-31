import { makeServer } from "../src/api.js";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const finance = randomUUID(),
  east = randomUUID();
const server = makeServer({ finance, east });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const call = async (token, value) => {
  const t = performance.now();
  const res = await fetch(
    "http://127.0.0.1:" + server.address().port + "/v1/billing",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(value),
    },
  );
  return {
    http: res.status,
    ...(await res.json()),
    elapsedMs: Math.round(performance.now() - t),
  };
};
try {
  const query = "集团2026-11账单";
  assert.equal((await call("", { query })).http, 401);
  assert.equal((await call(east, { query, role: "finance" })).http, 400);
  assert.doesNotMatch((await call(east, { query })).text, /215.77|INV-/);
  const begin = performance.now();
  const rows = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      call(i % 2 ? east : finance, {
        query: i % 2 ? "东区2026-10与2026-11对账" : query,
      }),
    ),
  );
  const totalMs = Math.round(performance.now() - begin);
  for (const [i, r] of rows.entries()) {
    assert.equal(r.http, 200);
    assert.equal(r.status, "OK");
    assert.ok(r.text.includes(i % 2 ? "25.77" : "215.77"));
    if (i % 2) assert.doesNotMatch(r.text, /账户 B|INV-202611-B/);
    delete r.text;
  }
  const p = rows.map((a) => a.elapsedMs).sort((a, b) => a - b);
  const out = {
    note: "20 simultaneous local HTTP submissions / two active async slots / synthetic QuickJS / demo data only",
    totalMs,
    p50Ms: p[9],
    p95Ms: p[18],
    maxMs: p[19],
    rows,
  };
  writeFileSync("output/load.json", JSON.stringify(out, null, 2));
  console.log(totalMs, p[9], p[18], p[19]);
} finally {
  server.close();
}
