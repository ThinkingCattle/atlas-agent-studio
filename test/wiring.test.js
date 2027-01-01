import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, zipSync } from "fflate";
import { sample } from "../src/example.js";
import { pack, unpack } from "../src/archive.js";
import { runtime } from "../sandbox/runtime.js";
function sampleFlow() {
  const p = structuredClone(sample),
    a = p.agents[0],
    f = a.workflows[0];
  a.hook = "";
  f.steps = [
    {
      type: "script",
      nodeId: "amounts",
      inputPath: "$start.value",
      code: "return {items:[input,7]};",
    },
    {
      type: "branch",
      nodeId: "picked",
      condition: "return true;",
      then: [
        {
          type: "script",
          nodeId: "inside",
          inputPath: "$amounts.items.0",
          code: "return input;",
        },
      ],
      else: [],
    },
    {
      type: "loop",
      times: 2,
      nodeId: "sum",
      body: [{ type: "script", code: "return input+1;" }],
    },
    {
      type: "script",
      nodeId: "combine",
      inputs: { x: "$sum", y: "$amounts.items.1" },
      code: "return {total:input.x+input.y};",
    },
  ];
  f.outputPath = "$combine.total";
  return p;
}
test("named upstream fields survive ZIP and execute with scoped branch and loop outputs", async () => {
  const p = sampleFlow(),
    files = unzipSync(pack(p)),
    copy = unpack(pack(p));
  assert.deepEqual(copy, p);
  assert.ok(Object.keys(files).some((k) => k.endsWith("-canvas.svg")));
  const rt = runtime(
    copy.agents[0],
    {},
    () => {},
    () => {},
  );
  assert.equal(await rt.tool("support", { value: 4 }), 13);
  const mirror = Object.keys(files).find((k) => k.endsWith("-canvas.json"));
  files[mirror] = new TextEncoder().encode("{}");
  assert.throws(() => unpack(zipSync(files)), /镜像/);
  await assert.rejects(rt.tool("support", {}), /路径不存在/);
});
test("reject duplicate names, forward, prototype and out-of-scope references", () => {
  for (const path of [
    "$inside",
    "$start.__proto__",
    "$combine",
    "$notHere",
    "$start.constructor",
  ]) {
    const p = sampleFlow();
    p.agents[0].workflows[0].steps[3].inputs.x = path;
    assert.throws(() => pack(p));
  }
  const p = sampleFlow();
  p.agents[0].workflows[0].steps[1].nodeId = "amounts";
  assert.throws(() => pack(p));
});
