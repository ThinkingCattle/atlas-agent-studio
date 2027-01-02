import test from "node:test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { sample } from "../src/example.js";
import { unpack } from "../src/archive.js";

test("authenticated API, key redaction, upload preview and argument rejection", async (t) => {
  const dir = await mkdtemp(".ui-api-");
  const secret = randomUUID(),
    token = randomUUID();
  const proc = spawn(process.execPath, ["src/server.js"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      ATLAS_TOKEN: token,
      ATLAS_DATA: dir,
      PORT: "0",
    },
  });
  t.after(async () => {
    proc.kill();
    await once(proc, "exit");
    await rm(dir, { recursive: true, force: true });
  });
  const [line] = await once(proc.stdout, "data");
  const base = String(line).trim().split(" ")[1] + "/api/";
  const headers = {
    "X-Atlas": "1",
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  assert.equal((await fetch(base + "state")).status, 401);
  assert.equal(
    (
      await fetch(base + "state", {
        headers: { Authorization: "Bearer " + token },
      })
    ).status,
    403,
  );
  const put = (body) =>
    fetch(base + "models", {
      headers,
      method: "PUT",
      body: JSON.stringify(body),
    });
  const model = {
    name: "remote",
    baseUrl: "https://example.org/v1",
    chat: "chat",
    embedding: "emb",
  };
  assert.equal((await put({ ...model, apiKey: secret })).status, 200);
  const state = await (await fetch(base + "state", { headers })).json();
  assert.equal(JSON.stringify(state).includes(secret), false);
  assert.equal(state.models.at(-1).hasKey, true);
  await put({ ...model, baseUrl: "https://example.net/v1" });
  assert.equal(
    (await (await fetch(base + "state", { headers })).json()).models.at(-1)
      .hasKey,
    false,
  );
  const zip = await readFile("examples/Atlas.zip");
  assert.deepEqual(unpack(zip), sample);
  const upload = await fetch(base + "import", {
    method: "POST",
    body: zip,
    headers: { ...headers, "Content-Type": "application/zip" },
  });
  assert.deepEqual(await upload.json(), sample);
  assert.equal(
    (
      await fetch(base + "run/Atlas/Atlas-Agent", {
        method: "POST",
        headers,
        body: JSON.stringify({ message: "run", params: { unexpected: true } }),
      })
    ).status,
    400,
  );
});
