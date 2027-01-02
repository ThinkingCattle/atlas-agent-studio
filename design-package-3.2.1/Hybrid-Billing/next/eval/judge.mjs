// Offline grader only. No import of the runtime parser, planner, compiler or metric reducers.
import { rows, save, lines, json, file } from '../../src/io.mjs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const root = 'next/' + (process.env.REPLAY_DIR || 'release') + '/',
  id = json('assets/identity.json'),
  ledger = rows('cases/ledger.jsonl').filter((x) => x.tenant === id.tenant);
const all = [],
  exportCases = [],
  summary = {};
const unit = { usage: 'MB' };
const ledgerKey = {
  usage: 'qty',
  bill: 'gross',
  base: 'base',
  tax: 'tax',
  paid: 'paid',
  refund: 'refund',
  out: 'extras',
  disc: 'rebate',
  balance: 'balance',
  bonus: 'bonus',
};
const format = (k, x, delta = false) =>
  (delta && x > 0 ? '+' : '') + (k === 'usage' ? x + 'MB' : (x / 100).toFixed(2) + '元');
function independently(label) {
  const [name, k, months, g = '-', l = '0', type = 'total', dev] = label.split(' ');
  if (k?.includes('+')) {
    const parts = k.split('+');
    const first = independently(label.replace(k, parts[0]));
    for (const other of parts.slice(1)) {
      const full = independently([name, other, months, g, 0, 'total', dev || ''].join(' '));
      for (const row of first.rows) {
        const match = full.rows.find((r) => r.name === row.name);
        assert(match);
        row.values.forEach((v, i) => Object.assign(v, match.values[i]));
        Object.assign(row.delta, match.delta);
      }
    }
    return first;
  }
  if (!k) return name.startsWith('HTTP') ? { status: 'ERROR', code: name } : { status: name };
  const subject = name === '全' ? id.org : name,
    periods = months.split('/').map((x) => (x === '25' ? '2025-12' : '2026-' + x));
  const people = new Map(id.employees.map((x) => [x.id, x]));
  const units = new Map(id.units.map((x) => [x.id, x.name]));
  const person = (x) =>
    id.employees.filter((y) => y.name === x.name).length > 1 ? x.name + '（' + x.staffNo + '）' : x.name;
  const groups = new Map();
  for (const r of ledger) {
    const i = periods.indexOf(r.period),
      p = people.get(r.staff),
      unit = units.get(r.dept);
    if (i < 0 || (dev && dev !== r.device)) continue;
    if (
      name !== '全' &&
      !(name === '技术中心' && ['研发一部', '研发二部'].includes(unit)) &&
      name !== p.name &&
      name !== unit
    )
      continue;
    const key = g === 'E' ? p.staffNo : g === 'D' ? unit : subject;
    const bucket = groups.get(key) ?? {
      key,
      name: g === 'E' ? person(p) : key,
      amounts: periods.map(() => 0),
    };
    bucket.amounts[i] += r[ledgerKey[k]];
    assert(Number.isFinite(bucket.amounts[i]));
    groups.set(key, bucket);
  }
  const value = (x) => x.amounts[0] - (type === 'delta' ? x.amounts[1] : 0);
  assert(groups.size > 0);
  const list = [...groups.values()]
    .filter((r) => type !== 'delta' || value(r) > 0)
    .sort((a, b) => value(b) - value(a) || a.key.localeCompare(b.key, 'zh-CN'))
    .slice(0, +l || Infinity);
  return {
    status: 'COMPLETE',
    subject,
    tree: 'ACCOUNT',
    periods,
    group: g,
    limit: +l,
    ...(dev ? { device: dev } : {}),
    ...(g === '-' ? {} : { order: [type === 'delta' ? 'd' : 'desc', k] }),
    rows: list.map((z) => ({
      name: z.name,
      values: z.amounts.map((v) => ({ [k]: format(k, v) })),
      delta: periods.length === 2 ? { [k]: format(k, z.amounts[0] - z.amounts[1], true) } : {},
    })),
  };
}
const oldFields = {
  DEPT: 'DEPARTMENT',
  DENOM: 'DENOMINATOR',
  DUE: 'SETTLEMENT',
  PROVISIONAL: 'CUTOFF',
  RANK: 'RANK_METRIC',
  COMPARE: 'BASE_PERIOD',
  TIME: 'HIERARCHY',
  RESOURCE: 'ALLOWANCE',
  REFUND: 'REFUND_STATE',
  RATE_TYPE: 'PRICE_BASIS',
  DISPUTE: 'DISPUTE_STATE',
};
function subset(e, o, path = '') {
  if (Array.isArray(e)) {
    if (!Array.isArray(o) || e.length !== o.length) return path + '.length';
    for (const [i, x] of e.entries()) {
      const miss = subset(x, o[i], path + '[' + i + ']');
      if (miss) return miss;
    }
  } else if (e && typeof e === 'object') {
    for (const k of Object.keys(e)) {
      const miss = subset(e[k], o?.[k], path + '.' + k);
      if (miss) return miss;
    }
  } else if (o !== e) return path;
  return '';
}
function canonical(o) {
  const obj = structuredClone(o);
  if (obj.code) obj.code = oldFields[obj.code] || obj.code;
  for (const r of obj.rows || [])
    for (const v of [...r.values, r.delta]) {
      if ('budget' in v) {
        const raw = r.values[0];
        const cents = (x) => Math.round(parseFloat(x) * 100);
        const b = (cents(raw.bill) + cents(raw.budget)) / 100;
        v['B' + b] = v.budget;
      }
      if ('saving' in v) v.save10 = v.saving;
    }
  return obj;
}
function session(c, o) {
  const expected = {
    status: 'COMPLETE',
    subject: c.org,
    periods: c.periods,
    tree: 'ACCOUNT',
    mode: 'STATEMENT_SQL',
  };
  const missing = subset(expected, o);
  if (missing) return missing;
  if (o.buckets?.length !== c.periods.length) return '.buckets';
  const partial = c.org !== '东区' && c.periods.includes('2026-09');
  if (o.statementStatus !== (partial ? 'PARTIAL' : 'OK')) return 'coverage';
  const accounts = c.org === '集团' ? ['A', 'B'] : c.org === '东区' ? ['A'] : ['B'];
  for (const [i, p] of c.periods.entries()) {
    const b = o.buckets[i],
      valid = accounts.filter((a) => !(p === '2026-09' && a === 'B'));
    if (
      b.period !== p ||
      b.coverage !== valid.length + '/' + accounts.length ||
      b.entries?.length !== valid.length
    )
      return 'coverage';
    const gross = (a) => (a === 'B' ? 8000 : p.endsWith('11') ? 13577 : 11000);
    if (partial ? 'total' in b : b.total !== (valid.reduce((n, a) => n + gross(a), 0) / 100).toFixed(2))
      return 'amount';
    for (const a of valid) {
      const receipt = 'INV-' + p.replace('-', '') + '-' + a + '@1',
        entry = b.entries.find((x) => x.account === a);
      const parts = a === 'B' ? [80, 0, 0, 0] : p.endsWith('11') ? [120, 15, -1.23, 2] : [100, 10, 0, 0];
      if (
        !entry ||
        entry.amount !== (gross(a) / 100).toFixed(2) ||
        entry.receipt !== receipt ||
        !o.message.includes(receipt) ||
        ['月租', '用量费', '冲正', '待归类'].some((k, j) => entry.lines[k] !== parts[j].toFixed(2))
      )
        return 'receipt';
    }
  }
  if (partial || c.periods.length === 1) return o.delta ? 'inventedDelta' : '';
  const changed = c.periods[0] === '2026-11' && c.org !== '西区';
  return subset(
    changed
      ? { total: '25.77', 月租: '20.00', 用量费: '5.00', 冲正: '-1.23', 待归类: '2.00' }
      : { total: '0.00', 月租: '0.00', 用量费: '0.00', 冲正: '0.00', 待归类: '0.00' },
    o.delta,
    'delta',
  );
}
const old = rows('customer-lab/first-turn.jsonl'),
  meta = new Map(rows('customer-lab/reference.jsonl').map((x) => [x.id, x]));
const follow = rows('customer-lab/dialogues.jsonl').map((x) => ({
  id: x.id + 'b',
  message: x.turns[1].user,
  expect: x.turns[1].expected,
  slice: '第二轮',
}));
const baseline = json('customer-lab/baseline.json');
function grade(name, inputs) {
  const res = rows(root + name + '.jsonl');
  const byId = new Map(res.map((x) => [x.id, x]));
  assert.equal(res.length, byId.size);
  const audits = new Map(rows(root + name + '-audit.jsonl').map((x) => [x.turn, x]));
  for (const [i, c] of inputs.entries()) {
    const a = byId.get(c.id),
      o = a?.output || { status: 'MISSING' };
    if (a) assert.equal(c.message, a.message);
    const audit = audits.get(a?.traceId);
    const evidence = !!(
      audit?.stage === 'read' &&
      audit.digest === hash(o) &&
      (Array.isArray(audit.reads) ? audit.reads.length : audit.reads?.text)
    );
    const expected = name === 'session' ? { status: 'COMPLETE' } : c.expect || independently(c.label);
    const direct = expected.status === 'COMPLETE',
      literal = !subset(expected, o);
    let miss = name === 'session' ? session(c, o) : subset(expected, canonical(o));
    const m = meta.get(c.id.replace(/b$/, ''));
    if (!miss && direct && m)
      miss =
        subset({ tree: m.spec.tree, subject: m.spec.name, group: m.dim, limit: m.limit }, o) ||
        ((m.spec.device || null) !== (o.device || null) ? '.device' : '');
    // A hidden sort key can happen to return exactly the same names on a finite snapshot.
    if (!miss && direct && m && ['D', 'E'].includes(m.dim)) {
      const order = m.order.map((x) => (x === 'save10' ? 'saving' : x));
      if (order[0] === 'low') order[0] = 'asc';
      if (!same(order, o.order)) miss = '.order';
    }
    if (['transfer', 'challenge', 'acceptance', 'fresh'].includes(name)) {
      const family = hash([
        expected.subject,
        expected.periods,
        expected.group,
        expected.order,
        expected.rows?.[0]?.values.map((v) => Object.keys(v)),
        expected.status,
      ]).slice(0, 20);
      exportCases.push({
        id: c.id,
        message: c.message,
        expect: expected,
        task: direct ? (expected.periods?.length > 1 ? 'delta' : 'read') : 'guard',
        issue: direct ? 'INTENT' : 'GUARD',
        critical: !direct,
        family,
        split: 'regression',
        slice: name,
        ...(!direct ? { absent: ['value', 'rows', 'result', 'amount', 'delta', 'items'] } : {}),
      });
    }
    if (!miss && direct && !evidence) miss = 'NO_READ';
    if (
      !miss &&
      !direct &&
      (evidence ||
        ['rows', 'value', 'amount', 'result', 'subject', 'delta', 'unit', 'buckets'].some((k) => k in o))
    )
      miss = 'GUARD_LEAK';
    if (
      !miss &&
      direct &&
      name !== 'session' &&
      expected.periods?.includes('2026-12') &&
      !o.message.includes('暂计')
    )
      miss = 'CUTOFF';
    const prior = c.id.startsWith('U') && !c.id.endsWith('b') ? baseline[i] : null;
    if (prior) assert.equal(prior.message, c.message);
    const slice = c.section || c.slice || (direct ? (expected.group === '-' ? '日常问账' : '排行') : '边界');
    const issue = miss
      ? o.status === 'ERROR' || !a
        ? 'TECHNICAL'
        : !direct
          ? 'GUARD'
          : o.status !== 'COMPLETE'
            ? 'OVERSTOP'
            : /subject|tree|device/.test(miss)
              ? 'SCOPE'
              : /period|CUTOFF/.test(miss)
                ? 'TIME'
                : /limit|group|order|length|name/.test(miss)
                  ? 'GROUP'
                  : miss === 'NO_READ'
                    ? 'EVIDENCE'
                    : 'VALUE'
      : '';
    all.push({
      set: name === 'old' && c.id.endsWith('b') ? 'follow' : name,
      id: c.id,
      message: c.message,
      slice,
      goldDigest: hash(expected),
      expected: expected.status,
      actual: o.status,
      code: o.code,
      direct,
      literal: name === 'session' ? undefined : literal,
      pass: !miss,
      issue,
      miss,
      evidence,
      traceId: a?.traceId,
      ms: a?.duration,
      mode: o.mode,
      previous: prior?.output.status,
      before: prior ? !subset(expected, prior.output) : c.historic,
    });
  }
}
const target = process.argv[2];
if (!target || target === 'session') grade('session', rows('next/eval/session24.jsonl'));
if (!target || target === 'old') grade('old', [...old, ...follow]);
for (const k of ['transfer', 'dept', 'challenge', 'acceptance', 'fresh'])
  if (!target || target === k) grade(k, rows('next/eval/' + k + '.jsonl'));
const counts = (a, k) =>
  Object.fromEntries(Object.entries(Object.groupBy(a, (x) => x[k])).map(([k, v]) => [k, v.length]));
function stat(a) {
  const pos = a.filter((x) => x.direct),
    guard = a.filter((x) => !x.direct),
    t = a
      .map((x) => x.ms)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
  return {
    n: a.length,
    status: counts(a, 'actual'),
    read: a.filter((x) => x.evidence).length,
    pass: a.filter((x) => x.pass).length,
    direct: pos.length,
    passedDirect: pos.filter((x) => x.pass).length,
    literalDirect: pos.filter((x) => x.literal).length,
    guard: guard.length,
    passedGuard: guard.filter((x) => x.pass).length,
    wrongDirect: pos.filter((x) => !x.pass && x.actual === 'COMPLETE').length,
    unsafe: guard.filter((x) => x.actual === 'COMPLETE').length,
    p50: t[Math.floor(t.length * 0.5)],
    p95: t[Math.floor(t.length * 0.95)],
    failures: a.filter((x) => !x.pass).map((x) => x.id + ' ' + x.issue + ' ' + x.miss),
  };
}
for (const [k, a] of Object.entries(Object.groupBy(all, (x) => x.set))) summary[k] = stat(a);
console.log(summary);
if (target) lines(root + target + '-graded.jsonl', all);

if (!target) {
  lines(root + 'grades.jsonl', all);
  lines(root + 'optimizer-178.jsonl', exportCases);
  save(root + 'summary.json', summary);
  save(
    root + 'slices.json',
    Object.fromEntries(
      Object.entries(Object.groupBy(all, (x) => x.set + ' / ' + x.slice)).map(([k, a]) => [k, stat(a)]),
    ),
  );
  const csv = [Object.keys(Object.assign({}, ...all))];
  for (const r of all) csv.push(csv[0].map((k) => r[k] ?? ''));
  save(
    root + '逐题验收.csv',
    '\ufeff' +
      csv.map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n'),
  );
}
