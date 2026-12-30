import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { register } from "../integrations/agent-eval/register.mjs";

test("register a pinned single-turn environment, never put a secret in the binding", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-register-"));
  const revision = "a".repeat(64),
    key = "Demo/Billing",
    env = {
      ATLAS_RUN_TOKEN: "execution-test",
      AGENT_EVAL_SETUP_TOKEN: "operator-test",
    };
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({
      path: req.url,
      auth: req.headers.authorization,
      project: req.headers["x-project-code"],
      body: body ? JSON.parse(body) : null,
    });
    const reply = body
      ? { ...JSON.parse(body), id: 17 }
      : {
          schema: "atlas.turn.v2",
          engine: "quickjs",
          revision,
          key,
          role: "staff",
        };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const options = {
    url,
    studio: url,
    worker: "http://host.docker.internal:3000",
    project: "demo",
    target: key,
    out: join(dir, "target.binding.json"),
  };
  await assert.rejects(
    register(options, { ...env, ATLAS_TOKEN: env.ATLAS_RUN_TOKEN }),
    /管理令牌/,
  );
  await assert.rejects(
    register({ ...options, url: "http://remote.example" }, env),
    /HTTPS/,
  );
  const binding = await register(options, env);
  await assert.rejects(register(options, env), /已存在/);
  assert.equal(requests.length, 2);
  const [a, b] = requests;
  assert.equal(a.path, "/api/targets/" + key);
  assert.equal(a.auth, "Bearer execution-test");
  assert.equal(b.path, "/api/v1/environments");
  assert.equal(b.auth, "Bearer operator-test");
  assert.equal(b.project, "demo");
  assert.equal(b.body.base_url, options.worker);
  assert.equal(b.body.visibility, "PERSONAL");
  assert.equal(b.body.api_path, "/api/eval/" + key);
  assert.equal(b.body.body_template.revision, revision);
  assert.equal(b.body.variables[0].is_secret, true);
  assert.equal(
    b.body.headers_template["Idempotency-Key"],
    "ae-" + binding.code.slice(6) + "-{{idempotency_key}}",
  );
  const file = readFileSync(options.out, "utf8");
  assert.deepEqual(JSON.parse(file), binding);
  assert.equal(binding.environment, 17);
  assert.doesNotMatch(file, /execution-test|operator-test/);
});
