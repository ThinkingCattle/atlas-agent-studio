import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
// One authenticated principal per process. External IDs are assertions, never grants.
export async function openGateway({ token, principal, port, run, expand }) {
  const threads = new Map();
  const server = createServer(async (req, res) => {
    const send = (code, body = {}) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST' || req.url !== '/v1/ask' || req.headers.authorization !== 'Bearer ' + token)
      return send(403);
    try {
      const parts = [];
      let bytes = 0;
      for await (const c of req) {
        if ((bytes += c.length) > 16384) return send(413);
        parts.push(c);
      }
      const b = JSON.parse(Buffer.concat(parts).toString());
      if (
        !b ||
        Object.keys(b).some((k) => !['custId', 'currentDept', 'message', 'continuation'].includes(k)) ||
        typeof b.message !== 'string' ||
        !b.message.trim() ||
        b.message.length > 1450 ||
        b.message.includes('␞')
      )
        return send(400);
      if (b.custId !== principal.custId || (b.currentDept !== undefined && b.currentDept !== principal.dept))
        return send(403);
      for (const [k, v] of threads) if (v.exp < Date.now()) threads.delete(k);
      let q = b.message;
      if (b.continuation !== undefined) {
        const prev = threads.get(b.continuation);
        if (!prev) return send(409);
        threads.delete(b.continuation);
        q = prev.q + '␞' + b.message;
        if (q.length > 1500) return send(400);
      }
      const r = await run(q);
      if (!r?.output || r.error) {
        console.error('turn', r?.error);
        return send(502);
      }
      const output = expand(r.output, r.id);
      let continuation;
      if (!b.continuation && output.status === 'CLARIFY') {
        if (threads.size >= 500) threads.delete(threads.keys().next().value);
        continuation = randomUUID();
        threads.set(continuation, { q, exp: Date.now() + 300000 });
      }
      return send(200, { output, continuation, traceId: r.id });
    } catch (e) {
      console.error(e.name);
      return send(e instanceof SyntaxError ? 400 : 502);
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
