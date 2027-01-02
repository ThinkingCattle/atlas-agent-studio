import test from 'node:test';
import assert from 'node:assert/strict';
import { openStores } from '../../Hybrid-Billing/src/stores.mjs';
import { createHost, prepare } from '../runtime/host.mjs';
import { runApproved } from '../runtime/agent.mjs';
import { context, ids, contracts } from '../runtime/cards.mjs';
import { openRecall } from '../runtime/retrieve.mjs';
import { estimate, binOf } from '../runtime/confidence.mjs';
import { inspectKeys } from '../runtime/evidence.mjs';
import { verifyPlan } from '../runtime/model.mjs';
import history from '../runtime/dict42.cjs';
import fs from 'node:fs';
const goal = (quote, measure = 'out', operation = 'value', month = '2026-11') => ({
  quote,
  plan: { measure, operation, month },
  list: ids,
});
const g = goal('Overage in November');
const host = createHost({
  cypher() {
    throw Error('SHOULD_NOT_READ');
  },
  query() {
    throw Error('SHOULD_NOT_READ');
  },
});
test('The model cannot inject scope, code, additional fields or unlisted metrics', () => {
  for (const bad of [
    { ...g.plan, tenant: 'another' },
    { ...g.plan, sql: 'select 1' },
    { ...g.plan, measure: 'constructor' },
    { ...g.plan, operation: 'update' },
    { ...g.plan, month: '2027-01' },
  ])
    assert.throws(() => verifyPlan(bad, ids), /MODEL_CONTRACT/);
  assert.throws(() => verifyPlan(g.plan, ['bill']), /MODEL_CONTRACT/);
});
test('The host rejects unauthorized identity, omission and invalid second goals before reading data', async () => {
  await assert.rejects(host.atlas_query(g.quote, g, { ...context, tenant: 'other' }), /SCOPE/);
  await assert.rejects(host.atlas_query('more than ' + g.quote, g), /GOAL_COVERAGE/);
  await assert.rejects(
    host.atlas_plan({ question: g.quote + '; incomplete', goals: [g, goal('incomplete', 'unknown')] }),
    /CLARIFY/,
  );
  await assert.rejects(
    host.atlas_plan({
      question: g.quote + '; cost',
      goals: [g, goal('cost', 'out', 'difference', '2026-09')],
    }),
    /MISSING_PERIOD/,
  );
  await assert.rejects(
    host.atlas_plan({ question: g.quote + '; 2; 3; 4', goals: [g, g, g, g] }),
    /GOAL_COVERAGE/,
  );
  await assert.rejects(runApproved({ principal: { custId: 'x', role: 'finance' } }, null, null), /SCOPE/);
});
test('A tight cost budget blocks the complete batch before reading', async () => {
  await assert.rejects(createHost({}, { maxRows: 1 }).atlas_query(g.quote, g), /BUDGET/);
});
test('Scoped historical evidence must be corroborated and cannot be shared across tenants', async () => {
  const e = { id: 'bill', pos: 4, neg: 0, scopes: { '["finance",""]': { pos: 4, neg: 0 } } };
  const shard = { ...context, entries: { '["metric","expenses"]': [e] } };
  const r = () =>
    history.rank(shard, context, { kind: 'metric', term: 'expenses', scene: 'finance', allowed: ids });
  assert.equal(r().suggested, 'bill');
  assert.equal(r().requiresVerification, true);
  e.scopes['["finance",""]'].neg++;
  assert.equal(r().suggested, null);
  await assert.rejects(openRecall({ shard: { ...shard, tenant: 'another' } }), /SHARD_MISMATCH/);
});
test('Ranking calibration has five bins, Laplace smoothing and support flags', () => {
  assert.deepEqual([0, 0.199, 0.2, 0.4, 0.6, 0.8, 1].map(binOf), [0, 0, 1, 2, 3, 4, 4]);
  assert.equal(estimate(0, 0).smoothed, 0.5);
  assert.equal(estimate(29, 29).lowSupport, true);
  assert.equal(estimate(30, 25).lowSupport, false);
});
test('Unknown cardinalities block strict mode. Missing paths, fields and enums block even fixture mode', () => {
  const inventory = () => JSON.parse(fs.readFileSync(new URL('../runtime/manifest.json', import.meta.url)));
  assert.throws(() => inspectKeys(['paid']), /PATH|CARDINALITY/);
  assert.equal(inspectKeys(Object.keys(contracts), { strict: false }).evidence.length > 61, true);
  const m = inventory();
  m.rel = [];
  assert.throws(() => inspectKeys(['out'], { inventory: m, strict: false }), /PATH/);
  const a = inventory();
  a.fields.InvoiceLine.attrs = [];
  assert.throws(() => inspectKeys(['out'], { inventory: a }), /ATTRIBUTE/);
  const b = inventory();
  b.fields.InvoiceLine.category = ['BASE'];
  assert.throws(() => inspectKeys(['out'], { inventory: b }), /ENUM/);
});
test('A missing vector service is recorded. The live agent does not silently execute on a partial set', async () => {
  const prev = process.env.ATLAS_EMBED_URL;
  process.env.ATLAS_EMBED_URL = 'http://127.0.0.1:1';
  const pool = await openRecall({ budget: 500 });
  try {
    const r = await pool.lookup(g.quote);
    assert.deepEqual(r.degraded, ['vector']);
    assert.ok(r.shortlist.includes('out'));
    await assert.rejects(pool.lookup(g.quote, { ...context, role: 'visitor' }), /SCOPE/);
    await assert.rejects(
      runApproved(
        { question: g.quote, segments: [g.quote], principal: { role: 'finance', custId: context.tenant } },
        pool,
        host,
      ),
      /INCOMPLETE_RECALL/,
    );
  } finally {
    await pool.close();
    if (prev === undefined) delete process.env.ATLAS_EMBED_URL;
    else process.env.ATLAS_EMBED_URL = prev;
  }
});
test('Real store: complete goal coverage, reuse, scoped BYOD, mixed SQL, one projected name', async () => {
  const store = await openStores();
  try {
    const h = createHost(store, { allowFixtureObservations: true });
    const g2 = goal('How much above the plan in November?');
    const request = { question: g.quote + '; ' + g2.quote, goals: [g, g2] };
    const r = await h.atlas_plan(request);
    assert.equal(r.trace.reads, 1);
    assert.equal(r.trace.receipts.length, 2);
    assert.ok(r.trace.receipts[1].reused);
    const by = goal('BYOD spending in November', 'bill');
    const bs = await h.atlas_query(by.quote, by);
    assert.match(bs.output.message, /BYOD/);
    const mixed = goal('November spend per gigabyte', 'gbcost');
    assert.equal((await h.atlas_query(mixed.quote, mixed)).trace.receipts[0].route, 'MIXED_SQL');
    const t = goal('Who used most in November? Name only.', 'usage', 'top_person');
    const a = await h.atlas_query(t.quote, t);
    assert.doesNotMatch(a.output.message, /MB|CNY|acct|staff/);
    assert.deepEqual(Object.keys(a.output).sort(), ['message', 'status']);
    assert.throws(() => prepare(goal('BYOD and COPE'), false), /MULTIPLE_SCOPES/);
    const result = await runApproved(
      {
        question: request.question,
        segments: [g.quote, g2.quote],
        principal: { role: 'finance', custId: context.tenant },
      },
      {
        lookup: async () => ({
          shortlist: ids,
          evidence: { aliases: { list: [{ id: 'out' }] } },
          gap: 0.1,
          band: 'low',
          degraded: [],
        }),
      },
      h,
      {
        planner: async () => ({ plan: g.plan, usage: { total_tokens: 1 } }),
        supplement: async () => ({ shortlist: ids }),
      },
    );
    assert.equal(result.trace.reads, 1);
  } finally {
    await store.close();
  }
});
import { aggregate } from '../optimizer/history.mjs';
test('History counts distinct reviewed traces and keeps negative experience', () => {
  const event = {
    ...context,
    approved: true,
    trace: 'review-001',
    id: 'usage',
    span: 'data traffic',
    source: 'reviewed-service',
    outcome: 'positive',
  };
  const list = [event, event, { ...event, trace: 'review-002', outcome: 'negative' }];
  const x = aggregate(list).entries['["metric","data traffic"]'][0];
  assert.equal(x.pos, 1);
  assert.equal(x.neg, 1);
  assert.throws(() => aggregate([{ ...event, source: 'holdout' }]), /HISTORY/);
  assert.throws(() => aggregate([{ ...event, question: 'example' }]), /HISTORY/);
  assert.throws(() => aggregate([{ ...event, version: 'stale' }]), /HISTORY/);
  assert.throws(() => aggregate([event, { ...event, outcome: 'negative' }]), /CONFLICT/);
});
import { reviewChoice } from '../runtime/guard.mjs';
test('A weak neighborhood cannot authorize a third, uncorroborated choice', () => {
  const r = {
    degraded: [],
    evidence: {
      aliases: { list: [] },
      ontology: { list: [] },
      history: { list: [] },
      bm25: { list: [{ id: 'bill' }] },
      vector: { list: [{ id: 'paid' }] },
    },
  };
  assert.equal(reviewChoice(r, g.plan), 'GROUNDING_REVIEW');
  assert.equal(reviewChoice(r, goal('x', 'paid').plan), null);
});
test('No complete challenge utterance or reference answer is embedded in the runtime or agent source', () => {
  const read = (x) => fs.readFileSync(new URL(x, import.meta.url), 'utf8');
  const src =
    fs
      .readdirSync(new URL('../runtime/', import.meta.url))
      .filter((x) => x !== 'index.json')
      .map((x) => read('../runtime/' + x))
      .join('\n') +
    read('../studio/build.mjs') +
    read('../../Hybrid-Billing/en/catalog.json');
  const rows = JSON.parse(read('../../Atlas-Model-Trial/results.json')).reports[0].rows;
  for (const r of rows) {
    assert.ok(!src.toLowerCase().includes(r.question.toLowerCase()));
    assert.ok(!src.includes(r.reference.message));
  }
  assert.doesNotMatch(src, /from\s+['"][^'"]*\/(offline|optimizer|results)\//);
});
