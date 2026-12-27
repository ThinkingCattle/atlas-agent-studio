import { createInterface } from "node:readline";
const route = process.argv[2];
async function respond({ method, params, id }) {
  if (id === undefined) return;
  const send = (obj) =>
    console.log(JSON.stringify({ jsonrpc: "2.0", id, ...obj }));
  try {
    if (method === "initialize")
      return send({
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "atlas", version: "1.0.0" },
        },
      });
    if (method === "ping") return send({ result: {} });
    if (!["tools/list", "tools/call"].includes(method))
      return send({ error: { code: -32601, message: "Unknown method" } });
    const response = await fetch(route + "/" + method, {
      method: "POST",
      body: JSON.stringify(params ?? {}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    send({ result });
  } catch (e) {
    send({ error: { code: -32603, message: e.message } });
  }
}
for await (const line of createInterface({ input: process.stdin }))
  await respond(JSON.parse(line));
