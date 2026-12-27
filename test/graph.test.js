import test from "node:test";
import assert from "node:assert/strict";
import { buildGraph, editTree, makeStep } from "../web/graph.js";
import { sample } from "../src/example.js";
import { pack, unpack } from "../src/archive.js";

const flow = () => structuredClone(sample.agents[0].workflows[0]);
test("legacy workflows render an editable chain without altering the asset", () => {
  const f = flow();
  const g = buildGraph(f);
  assert.deepEqual(
    g.nodes.map((n) => n.data.type),
    ["start", "script", "knowledge", "tool", "end"],
  );
  assert.deepEqual(
    g.edges.map((e) => e.data.slot.index),
    [0, 1, 2, 3],
  );
  assert.deepEqual(f, flow());
});
test("inserting nested lanes, moving across branches, deleting and serializing retain the right offsets", () => {
  let f = flow();
  f.layout = { "steps.1": { x: 0, y: -70 } };
  const insert = (path, index, kind) => {
    f = editTree(f, { type: "insert", kind, slot: { path, index } }).flow;
  };
  insert("steps", 1, "branch");
  insert("steps.1.then", 0, "loop");
  insert("steps.1.then.0.body", 0, "script");
  assert.equal(f.layout["steps.2"].y, -70);
  const g = buildGraph(f);
  assert.ok(
    g.edges.some(
      (e) => e.sourceHandle === "back" && e.target === "steps.1.then.0",
    ),
  );
  assert.equal(g.nodes.filter((n) => n.data.type === "slot").length, 1);
  const target = "steps.2";
  f = editTree(f, {
    type: "connect",
    source: "steps.1",
    sourceHandle: "else",
    target,
  }).flow;
  assert.equal(f.steps[1].else[0].type, "knowledge");
  assert.equal(f.layout["steps.1.else.0"].y, -70);
  const p = structuredClone(sample);
  p.agents[0].workflows = [f];
  assert.deepEqual(unpack(pack(p)), p);
  f = editTree(f, { type: "delete", target: "steps.1" }).flow;
  assert.deepEqual(
    f.steps.map((n) => n.type),
    ["script", "tool"],
  );
  assert.equal(f.layout, undefined);
});
test("reconnecting moves the target once, disallows cycles, preserves other execution steps", () => {
  const f = flow();
  const result = editTree(f, {
    type: "connect",
    source: "steps.2",
    sourceHandle: "out",
    target: "steps.0",
  });
  assert.deepEqual(
    result.flow.steps.map((s) => s.type),
    ["knowledge", "tool", "script"],
  );
  assert.equal(result.selected, "steps.2");
  const loop = makeStep("loop");
  loop.body.push(makeStep("script"));
  f.steps.push(loop);
  assert.throws(
    () =>
      editTree(f, {
        type: "connect",
        source: "steps.3.body.0",
        sourceHandle: "out",
        target: "steps.3",
      }),
    /自身/,
  );
  assert.equal(f.steps.length, 4);
});
test("rejects arbitrary data in layout", () => {
  const p = structuredClone(sample);
  p.agents[0].workflows[0].layout = { bad: { x: 1, y: 2 } };
  assert.throws(() => pack(p));
});
