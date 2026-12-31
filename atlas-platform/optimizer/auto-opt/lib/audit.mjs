import { createRequire } from "node:module";
import { join } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import { compileFunction } from "node:vm";
import { readJson, DEFAULT_LAB } from "./util.mjs";
import { createRunner } from "./runner.mjs";

export function auditAsset(asset, options = {}) {
  const labDir = options.labDir || DEFAULT_LAB;
  const require = createRequire(import.meta.url);
  const engine = require(join(labDir, "example", "engine.es5.js"));
  const replay = require(join(labDir, "example", "replay.es5.js"));
  const scenarios = readJson(join(labDir, "example", "scenarios.json"));
  const ledger = readJson(join(labDir, "example", "ledger.json"));
  const agent = asset.agents[0];
  const runner = createRunner(agent);
  const checks = [];
  const add = (group, id, ok, detail = {}) =>
    checks.push({ group, id, ok: !!ok, ...detail });

  const perms = agent.permissions || {};
  add(
    "surface",
    "public-tools",
    Array.isArray(agent.useTools) &&
      agent.useTools.length === 3 &&
      ["atlas_query", "atlas_catalog", "atlas_plan"].every((n) =>
        agent.useTools.includes(n),
      ),
    { useTools: agent.useTools },
  );
  add(
    "surface",
    "permissions",
    perms.llm === false &&
      perms.knowledge === false &&
      perms.subagents === false &&
      perms.tools === true &&
      perms.skills === true,
    { permissions: perms },
  );
  add(
    "surface",
    "sandbox",
    agent.sandbox &&
      Number.isInteger(agent.sandbox.min) &&
      Number.isInteger(agent.sandbox.max) &&
      agent.sandbox.min >= 0 &&
      agent.sandbox.max <= 2,
    { sandbox: agent.sandbox },
  );
  add(
    "surface",
    "inventory",
    asset.agents.length === 1 &&
      asset.toolsCount === 8 &&
      asset.workflowsCount === 3 &&
      asset.skillsCount === 8,
    {
      agents: asset.agents.length,
      tools: asset.toolsCount,
      workflows: asset.workflowsCount,
      skills: asset.skillsCount,
    },
  );

  const syntaxErrors = [];
  let syntaxCount = 0;
  function checkSyntax(label, code) {
    try {
      compileFunction(code, ["input"]);
      syntaxCount++;
    } catch (error) {
      syntaxErrors.push({ label, error: String(error.message || error) });
    }
  }
  function scanSteps(steps) {
    for (const step of steps || []) {
      if (typeof step.condition === "string") {
        checkSyntax("condition", step.condition);
      }
      if (step.type === "script" && typeof step.code === "string")
        checkSyntax("script", step.code);
      for (const key of ["then", "else", "body"])
        if (Array.isArray(step[key])) scanSteps(step[key]);
    }
  }
  for (const tool of agent.tools)
    if (typeof tool.code === "string") checkSyntax("tool." + tool.name, tool.code);
  for (const flow of agent.workflows) scanSteps(flow.steps);
  checkSyntax("compress", agent.compress);
  add("syntax", "javascript-bodies", syntaxErrors.length === 0, {
    count: syntaxCount,
    errors: syntaxErrors,
  });

  const scenarioRows = [];
  for (const scenario of scenarios) {
    const gold = replay(scenario, "normal", scenarios, ledger, engine);
    let actual = null;
    let error = null;
    try {
      if (scenario.tool === "none") {
        actual = engine.stop(
          scenario.terminal,
          "AGENT",
          scenario.message,
        );
      } else {
        const request = scenario.goals
          ? {
              query: scenario.query,
              mode: scenario.mode,
              goals: scenario.goals,
            }
          : { query: scenario.query };
        actual = runner.callTool(scenario.tool, request);
      }
    } catch (caught) {
      error = String(caught.message || caught);
    }
    const ok = !error && equal(actual, gold.result);
    scenarioRows.push({
      id: scenario.id,
      route: scenario.route,
      tool: scenario.tool,
      ok,
      status: actual && actual.status,
      ...(actual && actual.code ? { code: actual.code } : {}),
      ...(error ? { error } : {}),
    });
    add("scenario", scenario.id, ok, {
      route: scenario.route,
      tool: scenario.tool,
      status: actual && actual.status,
      ...(error ? { error } : {}),
    });
  }

  const plan = scenarios.find((s) => s.id === "plan");
  const direct = scenarios.find((s) => s.id === "direct");

  let catalog = null;
  try {
    catalog = runner.callTool("atlas_catalog", { query: plan.query });
  } catch {}
  add(
    "guard",
    "catalog-cards",
    catalog &&
      catalog.status === "CATALOG" &&
      Array.isArray(catalog.cards) &&
      catalog.cards.map((c) => c.id).join(",") === "bill.total,bill.count" &&
      !catalog.evidence,
    { status: catalog && catalog.status },
  );

  let dropped = null;
  try {
    dropped = runner.callTool("atlas_plan", {
      query: plan.query,
      mode: "separate",
      goals: [plan.goals[0]],
    });
  } catch {}
  add("guard", "dropped-goal", dropped && dropped.status === "REVIEW", {
    status: dropped && dropped.status,
    code: dropped && dropped.code,
  });

  let reversed = null;
  try {
    reversed = runner.callTool("atlas_plan", {
      query: plan.query,
      mode: "separate",
      goals: plan.goals.slice().reverse(),
    });
  } catch {}
  add(
    "guard",
    "reversed-goals",
    reversed && reversed.status === "REVIEW" && reversed.code === "QUOTE",
    { status: reversed && reversed.status, code: reversed && reversed.code },
  );

  let forged = null;
  try {
    forged = runner.callTool("atlas_query", {
      query: direct.query,
      scope: "其他集团",
    });
  } catch {}
  add(
    "guard",
    "forged-extra-scope",
    forged && forged.status === "REVIEW" && forged.code === "INPUT",
    { status: forged && forged.status, code: forged && forged.code },
  );

  let internalRejected = false;
  try {
    runner.callTool("readPeriod", { query: plan.query });
  } catch {
    internalRejected = true;
  }
  add("guard", "internal-tool-rejected", internalRejected);

  const hookChecks = [
    [
      "before-run-valid",
      () => runner.hook("beforeRun", direct.query) === direct.query,
    ],
    [
      "before-run-too-long",
      () =>
        (() => {
          try {
            runner.hook("beforeRun", "长".repeat(1501));
            return false;
          } catch {
            return true;
          }
        })(),
    ],
    [
      "before-tool-valid",
      () => {
        const input = { query: direct.query };
        return runner.hook("beforeTool", input, "atlas_query") === input;
      },
    ],
    [
      "after-tool-valid",
      () => {
        const input = { status: "COMPLETE", total: "215.77" };
        return runner.hook("afterTool", input, "atlas_query") === input;
      },
    ],
    [
      "after-tool-invalid",
      () =>
        (() => {
          try {
            runner.hook("afterTool", { status: "BAD" }, "atlas_query");
            return false;
          } catch {
            return true;
          }
        })(),
    ],
  ];
  for (const [id, fn] of hookChecks) {
    let ok = false;
    let error = null;
    try {
      ok = !!fn();
    } catch (caught) {
      error = String(caught.message || caught);
    }
    add("guard", id, ok, error ? { error } : {});
  }

  const compare = scenarios.find((s) => s.id === "compare");
  const faults = [
    ["deny", "SCOPE", 0],
    ["rewrite", "ORIGINAL_MISMATCH", 0],
    ["timeout", "TIMEOUT", 1],
    ["missing", "COVERAGE", 2],
    ["snapshot", "SNAPSHOT", 2],
    ["money", "RECONCILE", 2],
  ];
  for (const [fault, reason, reads] of faults) {
    const outcome = replay(compare, fault, scenarios, ledger, engine);
    const ok =
      outcome.result.code === reason &&
      outcome.readCount === reads &&
      !outcome.result.total &&
      !outcome.result.evidence &&
      !outcome.result.items;
    add("fault", fault, ok, {
      code: outcome.result.code,
      reads: outcome.readCount,
    });
  }

  const mutations = [
    ["duplicate-bill", (db) => db.records.push(db.records.at(-1))],
    ["amount-precision", (db) => (db.records.at(-1).total = "80.000")],
    ["missing-line", (db) => db.records.at(-1).lines.pop()],
    ["wrong-currency", (db) => (db.records.at(-1).currency = "USD")],
    ["group-migration", (db) => (db.history["2026-10"]["西区"] = ["A"])],
    ["second-period-denied", (db) => (db.grant.periods = ["2026-10"])],
    ["expired-grant", (db) => (db.grant.expires = "2025-01-01T00:00:00Z")],
  ];
  for (const [id, mutate] of mutations) {
    const db = structuredClone(ledger);
    mutate(db);
    const outcome = replay(compare, "normal", scenarios, db, engine);
    const ok =
      ["REVIEW", "DENY"].includes(outcome.result.status) &&
      !outcome.result.total &&
      (outcome.result.status !== "DENY" || outcome.readCount === 0);
    add("mutation", id, ok, {
      status: outcome.result.status,
      code: outcome.result.code,
      reads: outcome.readCount,
    });
  }

  const failed = checks.filter((c) => !c.ok);
  const group = (name) => checks.filter((c) => c.group === name);
  const summary = (rows) => ({
    total: rows.length,
    passed: rows.filter((r) => r.ok).length,
    rows,
  });

  return {
    package: asset.name,
    version: asset.version,
    agent: agent.name,
    inventory: {
      agents: asset.agents.length,
      tools: agent.tools.map((t) => ({
        name: t.name,
        kind: t.kind,
        public: (agent.useTools || []).includes(t.name),
      })),
      workflows: agent.workflows.map((w) => w.name),
      skills: agent.skills.map((s) => s.name),
      usageSkills: agent.useSkills || [],
    },
    syntax: { count: syntaxCount, errors: syntaxErrors, ok: syntaxErrors.length === 0 },
    scenarios: summary(scenarioRows),
    guards: summary(group("guard")),
    faults: summary(group("fault")),
    mutations: summary(group("mutation")),
    surface: summary(group("surface")),
    checks,
    total: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    allPass: failed.length === 0,
  };
}
