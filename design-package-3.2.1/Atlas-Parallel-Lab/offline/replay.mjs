// Evaluation only. Never loaded by runtime. Recreate model requests and re-run actual databases.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { openStores } from '../../Hybrid-Billing/src/stores.mjs';
import { createHost } from '../runtime/host.mjs';
import { definition } from '../runtime/model.mjs';
import { sha, ids, context } from '../runtime/cards.mjs';
import { weak } from '../runtime/expand.mjs';
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const rows = (p) => fs.readFileSync(p, 'utf8').trim().split('\n').map(JSON.parse);
const source = read('results/audit.recall.json'),
  gold = read('../Atlas-Model-Trial/results.json').reports[0].rows;
assert.equal(source.length, 12);
const a = rows('results/proposals.jsonl');
const sets = { short: a };
if (!process.argv.includes('--short')) {
  sets.full = rows('results/control.jsonl');
  if (!process.argv.includes('--full')) {
    const b = rows('results/supplement.jsonl');
    assert.deepEqual(
      b.map((x) => x.id),
      source.filter(weak).map((x) => x.id),
    );
    sets.adaptive = source.map((r, i) => (weak(r) ? b.find((x) => x.id === r.id) : a[i]));
  }
}
const store = await openStores();
const host = createHost(store, { allowFixtureObservations: true });
const output = {};
try {
  for (const [name, proposals] of Object.entries(sets)) {
    assert.equal(proposals.length, source.length);
    const data = [];
    for (let i = 0; i < source.length; i++) {
      const row = source[i],
        ref = gold[i],
        p = proposals[i];
      const { id, question } = row;
      assert.equal(p.id, id);
      assert.equal(ref.question, question);
      let list = name === 'full' ? ids : row.shortlist;
      if (p.rewrite) {
        list = [...new Set([...row.shortlist.slice(0, 4), ...p.extra.shortlist, ...row.shortlist])].slice(
          0,
          8,
        );
        assert.deepEqual(list, p.shortlist);
      }
      const { prompt, schema } = definition(list);
      assert.equal(p.signature, sha([context, question, list]));
      assert.equal(p.requestDigest, sha([prompt, question, schema]));
      let output, trace;
      const start = performance.now();
      try {
        ({ output, trace } = await host.atlas_query(question, { quote: question, plan: p.plan, list }));
      } catch (e) {
        output = { status: e.message === 'CLARIFY' ? 'CLARIFY' : 'REVIEW', code: e.message };
      }
      const dbMs = performance.now() - start;
      const resultMatch = !!trace && same(output, ref.reference),
        planMatch = same(p.plan, ref.expectedPlan);
      const issue = !list.includes(ref.expectedPlan.measure)
        ? 'RECALL'
        : !planMatch
          ? 'SELECTION'
          : !resultMatch
            ? 'EXECUTION'
            : 'OK';
      const cost = (k) => p.usage[k] + (p.rewrite?.usage[k] || 0);
      const pathMs = Math.round(
        dbMs + p.modelMs + (p.rewrite?.ms || 0) + (p.extra?.ms || 0) + (name === 'full' ? 0 : row.ms),
      );
      data.push({
        id,
        question,
        plan: p.plan,
        expectedPlan: ref.expectedPlan,
        issue,
        answer: output,
        reference: ref.reference,
        trace,
        resultMatch,
        planMatch,
        strict: resultMatch && planMatch,
        catalog: name === 'full' ? null : host.atlas_catalog(row).rankConfidence,
        dbMs,
        pathMs,
        modelMs: p.modelMs + (p.rewrite?.ms || 0),
        tokens: cost('total_tokens'),
        inTokens: cost('prompt_tokens'),
        hint: p.rewrite?.hint,
      });
    }
    const n = (fn) => data.filter(fn).length,
      times = (k) => data.map((x) => x[k]).sort((a, b) => a - b);
    const stats = {
      n: data.length,
      strict: n((x) => x.strict),
      answer: n((x) => x.resultMatch),
      plan: n((x) => x.planMatch),
      wrongDirect: n((x) => x.answer.status === 'COMPLETE' && !x.resultMatch),
      stops: n((x) => x.answer.status !== 'COMPLETE'),
      samplePath: n((x) => x.trace?.receipts[0].sampleOnly.length > 0),
      tokens: data.reduce((s, x) => s + x.tokens, 0),
      promptTokens: data.reduce((s, x) => s + x.inTokens, 0),
      p50model: times('modelMs')[5],
      p95model: times('modelMs')[11],
      sumP50: times('pathMs')[5],
      sumP95: times('pathMs')[11],
    };
    console.log(
      name,
      stats,
      data.filter((x) => !x.strict).map((x) => [x.id, x.issue, x.answer.code || x.plan.measure]),
    );
    output[name] = { stats, data };
  }
} finally {
  await store.close();
}
fs.writeFileSync('results/replay.json', JSON.stringify(output, null, 2) + '\n');
