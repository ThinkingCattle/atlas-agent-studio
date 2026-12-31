import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { openDB } from "./store.mjs";
import { read } from "./ontology.mjs";
import { once } from "node:events";
const db = openDB();
const key = randomBytes(24).toString("hex");
const files = new Map([
  ["/", ["text/html", read("ui/index.html")]],
  ["/style.css", ["text/css", read("ui/style.css")]],
  ["/app.js", ["text/javascript", read("ui/app.js")]],
]);
const server = createServer(async (req, res) => {
  const send = (code, content, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type + "; charset=utf-8" });
    res.end(type === "application/json" ? JSON.stringify(content) : content);
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  if (
    req.headers.host !== host ||
    (req.headers.origin && req.headers.origin !== origin)
  )
    return send(403, { error: "拒绝跨域请求" });
  if (req.url === "/favicon.ico" && req.method === "GET") {
    res.writeHead(204);
    return res.end();
  }
  if (req.method === "GET" && files.has(req.url)) {
    const [type, file] = files.get(req.url);
    return send(200, file, type);
  }
  if (
    req.method !== "POST" ||
    req.headers.authorization !== "Bearer " + key ||
    req.headers["content-type"] !== "application/json"
  )
    return send(403, { error: "请从启动窗口重新打开本次会话链接。" });
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 1500000) return send(413, { error: "数据过大" });
    }
    const { scope, revision, action, data = {} } = JSON.parse(raw);
    if (req.url === "/api/state") return send(200, db.state(scope));
    if (req.url === "/api/action")
      return send(200, db.act(scope, revision, action, data));
    if (req.url === "/api/compare")
      return send(200, db.compare(scope, data.query, data.mode, revision));
    if (req.url === "/api/report")
      return send(200, db.report(scope, data.ticket));
    if (req.url === "/api/zip") {
      const file = db.download(scope, data.kind, revision);
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="' + file.filename + '"',
      });
      return res.end(file.bytes);
    }
    return send(404, { error: "未知接口" });
  } catch (e) {
    send(400, { error: e.message.slice(0, 320) });
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const host = "127.0.0.1:" + server.address().port,
  origin = "http://" + host,
  url = origin + "/#" + key;
console.log(
  "Atlas Optimizer 1.0\n" +
    url +
    "\n仅限本机。请勿转发本次会话链接。保持窗口开启，按 Ctrl+C 停止。",
);
if (process.platform === "win32" && !process.argv.includes("--no-open"))
  spawn(process.env.SystemRoot + "\\explorer.exe", [url], {
    stdio: "ignore",
    detached: true,
  })
    .on("error", () => console.log("请手动打开上方链接。"))
    .unref();
let stopped = false;
function stop() {
  if (!stopped) {
    stopped = true;
    server.close(() => db.close());
  }
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
