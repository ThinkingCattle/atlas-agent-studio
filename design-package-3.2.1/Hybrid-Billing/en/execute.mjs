// Parameterized analytics over the signed tenant directory. No benchmark or oracle access.
import assert from 'node:assert/strict';
import { json } from '../src/io.mjs';
import { ontology, catalog } from '../src/stores.mjs';
import { identity, units, bindScope } from './org.mjs';
import { fields } from './metrics.mjs';
import { identifier, treeTitle, deviceTitle, scopeSet } from './scope.mjs';
import { render } from './present.mjs';
import { resolveBindings } from './binding.mjs';
const { physical, logical } = resolveBindings(json('en/binding.json'), ontology);
const tenant = identity.tenant,
  staff = new Map(identity.employees.map((x) => [x.id, x])),
  dept = new Map(units.map((x) => [x.id, x.name]));
const index = (p, a) => p + '/' + a;
const directory = json('data/directory.json');
const leaves = new Map(identity.units.map((r) => [r.id, r.name]));
const nodeKeys = new Map(
  directory.nodes
    .filter((r) => (r.tree === 'OPV' ? r.managementCustomerId === tenant : r.customerId === tenant))
    .map((r) => [r.key, r]),
);
const memberships = new Map();
for (const m of directory.members.filter((x) => x.customerId === tenant)) {
  const key = index(m.period, m.acct),
    row = memberships.get(key) ?? { groups: [], views: [] };
  if (m.tree === 'ACCOUNT')
    Object.assign(row, { device: m.device, staff: m.staff, dept: nodeKeys.get(m.key)?.unitId });
  const unit = nodeKeys.get(m.key);
  assert(unit && unit.tree === m.tree && unit.period === m.period);
  if (m.tree === 'GROUP') row.groups.push(leaves.get(unit.unitId));
  if (m.tree === 'OPV') row.views.push(leaves.get(unit.unitId));
  memberships.set(key, row);
}

const codes = ['Customer', 'BillingAccount'];
const column = (k) => catalog[physical(k)].storage === 'column';
export function compile(c) {
  let needed = [...new Set(c.allKeys.flatMap((k) => fields[k].kinds))];
  // Membership lists are resolved from the signed snapshot. No graph lookups for mixed plans.
  const byTree = c.dim === 'T' ? Object.keys(treeTitle) : [c.spec.tree];
  const sets = c.periods.map((p) => new Set(byTree.flatMap((t) => [...scopeSet(c, p, t)])));
  const company = c.metrics.includes('pct');
  const allowed = company
    ? c.periods.map((p) => scopeSet({ ...c, spec: { scope: 'tenant', subject: tenant, tree: 'ACCOUNT' } }, p))
    : sets;
  if (allowed.some((v) => !v.size)) throw Error('NO_SCOPE');
  const isSQL = needed.some(column);
  if (!isSQL) {
    needed.push(...codes, 'BillCycle');
    if (c.spec.scope === 'staff' || c.dim === 'E')
      needed.push('Employee', 'Subscriber', 'SubscriberIdentifier', 'PayRelation');
    if (byTree.includes('OPV')) needed.push('OrganizationPerspectiveView');
    if (byTree.includes('GROUP')) needed.push('SubscriberGroup', 'SubscriberGroupMembership');
    if (c.spec.device || c.dim === 'V') needed.push('DeviceEnrollment');
    if (c.allKeys.includes('bill')) needed.push('BillRun');
    if (
      c.allKeys.some((k) =>
        ['late', 'stageamt', 'latefee', 'stages', 'deliver', 'delLate', 'schedule'].includes(k),
      )
    )
      needed.push('Contract', 'MilestoneAgreement', 'Subscription');
    if (c.allKeys.some((k) => ['plan', 'pro', 'tier', 'priceunit', 'tariff'].includes(k)))
      needed.push('Subscription', 'OfferingVersion', 'OfferingPlan');
  }
  needed = [...new Set(needed)];
  const mode = !isSQL ? 'GRAPH' : needed.every(column) ? 'COLUMN_SQL' : 'MIXED_SQL';
  const params = { tenant },
    filter = c.periods
      .map((p, i) => {
        params['p' + i] = p;
        if (!isSQL) {
          params['a' + i] = [...allowed[i]];
          return '(v.period=$p' + i + ' AND list_contains($a' + i + ',v.acct))';
        }
        const names = [...allowed[i]].map((a, j) => {
          const k = 'a' + i + '_' + j;
          params[k] = a;
          return '$' + k;
        });
        return '(period=$p' + i + ' AND acct IN (' + names.join(',') + '))';
      })
      .join(' OR ');
  let text, extra;
  if (!isSQL) {
    params.types = needed.map(physical);
    text =
      'MATCH (v:V) WHERE v.tenant=$tenant AND (' +
      filter +
      ') AND list_contains($types,v.kind) RETURN ' +
      ['id', 'kind', 'period', 'acct', 'staff', 'dept', 'amount', 'units', 'tax', 'category', 'state']
        .map((k) => 'v.' + k + ' AS ' + k)
        .join(', ');
    if (c.allKeys.includes('dependency'))
      extra =
        "MATCH (s:V)-[e:R]->(v:V)-[r:R]->(b:V) WHERE v.tenant=$tenant AND s.tenant=$tenant AND b.tenant=$tenant AND r.tenant=$tenant AND e.tenant=$tenant AND s.kind='" +
        physical('Subscription') +
        "' AND e.kind='SUBSCRIBED_OFFER' AND v.kind='" +
        physical('ProductOffering') +
        "' AND b.kind='" +
        physical('ProductOffering') +
        "' AND (" +
        filter +
        ") AND s.period=v.period AND b.period=v.period AND s.acct=v.acct AND b.acct=v.acct AND r.kind IN ['DEPENDS_ON_OFFER','EXCLUDES_OFFER','REPLACES_OFFER'] RETURN v.id AS src,b.id AS dst,r.kind AS kind,v.acct AS acct";
  } else {
    text = [false, true]
      .map((f) => {
        const list = needed.filter((k) => column(k) === f);
        if (!list.length) return '';
        assert(list.every((k) => /^\w+$/.test(k)));
        return (
          'SELECT id,kind,period,acct,staff,dept,amount,units,tax,category,state FROM ' +
          (f ? 'column_records' : 'graph_snapshot') +
          ' WHERE tenant=$tenant AND (' +
          filter +
          ') AND kind IN (' +
          list
            .map(physical)
            .map((x) => "'" + x + "'")
            .join(',') +
          ')'
        );
      })
      .filter(Boolean)
      .join('\nUNION ALL\n');
  }
  return { mode, needed, sets, allowed, params, text, extra };
}
const match = (obj, k) => {
  const data = obj[k];
  if (!data?.length) throw Error('missing required ' + k + ' ' + obj.acct);
};
function pass([op, k, v], r) {
  const a = r.v[0];
  if (op === 'multi') return a.lines > 1;
  if (op === 'onlyone') return a.lines === 1;
  if (op === 'lateOnly') return a.late > 0;
  if (op === 'usageDown' || op === 'billDown') return r.diff[op.replace('Down', '')] < 0;
  if (a[k] == null) return false;
  switch (op) {
    case 'gt':
      return a[k] > +v;
    case 'ge':
      return a[k] >= +v;
    case 'lt':
      return a[k] < +v;
    case 'zero':
      return a[k] === 0;
    case 'positive':
      return a[k] > 0;
    case 'negative':
      return a[k] < 0;
    default:
      throw Error(op);
  }
}
async function execute(readStore, c) {
  const { mode, needed, sets, allowed, params, text, extra } = compile(c);
  const records =
    mode === 'GRAPH' ? await readStore.cypher(text, params) : await readStore.query(text, params);
  const { types, ...ctx } = params;
  const links = extra ? await readStore.cypher(extra, ctx) : [];

  const keys = new Map(c.periods.map((p, i) => [p, i]));
  const seen = new Set();
  const scopes = c.periods.map(() => new Map());
  const hit = {};
  for (const v of records) {
    const id = keys.get(v.period);
    assert(!seen.has(v.id) && allowed[id]?.has(v.acct));
    seen.add(v.id);
    v.kind = logical(v.kind);
    assert(needed.includes(v.kind));
    hit[v.kind] = (hit[v.kind] || 0) + 1;
    const month = scopes[keys.get(v.period)];
    if (!month.has(v.acct)) {
      const row = {
        acct: v.acct,
        staff: v.staff,
        period: v.period,
        dept: v.dept,
        deptName: dept.get(v.dept),
        ...memberships.get(index(v.period, v.acct)),
        links: links.filter((r) => r.acct === v.acct),
      };
      for (const k of needed) row[k] = [];
      month.set(v.acct, row);
    }
    const row = month.get(v.acct);
    assert.equal(row.staff, v.staff);
    assert.equal(row.dept, v.dept);
    row[v.kind].push(v);
  }
  // Preserve empty event buckets, not missing mandatory account facts.
  const grouped = new Map();
  const accountSummary = [];
  for (const [i, p] of c.periods.entries()) {
    const month = scopes[i];
    for (const acct of allowed[i])
      if (!month.has(acct)) {
        const anchor = memberships.get(index(p, acct));
        assert(anchor);
        const row = {
          acct,
          staff: anchor.staff,
          period: p,
          dept: anchor.dept,
          deptName: dept.get(anchor.dept),
          links: [],
        };
        for (const k of needed) row[k] = [];
        month.set(acct, row);
      }
    const all = [...month.values()];
    // A missing line cannot quietly shrink a company denominator.
    for (const row of all)
      for (const k of c.allKeys) {
        const f = fields[k];
        if (f.absence === 'review') match(row, f.source);
        if (f.operation === 'distinctStaff') {
          match(row, 'Employee');
          match(row, 'Subscriber');
        }
        if (f.operation === 'distinctAccounts') match(row, 'BillingAccount');
      }
    const context = {
      budget: c.budget,
      rate: c.rate,
      total: c.metrics.includes('pct') ? fields.bill.fn(all) : null,
    };
    const base = all.filter((x) => sets[i].has(x.acct));
    for (const x of base) {
      if (mode === 'GRAPH')
        for (const k of [
          ...codes,
          'BillCycle',
          'Employee',
          'PayRelation',
          'Subscriber',
          'SubscriberIdentifier',
          'DeviceEnrollment',
          'BillRun',
          'SubscriberGroup',
          'SubscriberGroupMembership',
          'OrganizationPerspectiveView',
          'Contract',
          'MilestoneAgreement',
          'OfferingVersion',
          'OfferingPlan',
          'Subscription',
        ])
          if (needed.includes(k)) match(x, k);
      for (const k of [
        'Invoice',
        'InvoiceLine',
        'UsageSummary',
        'TaxBill',
        'BalanceSnapshot',

        'ResourceQuota',
      ])
        if (needed.includes(k)) match(x, k);
      const device = memberships.get(index(x.period, x.acct)).device;
      assert(deviceTitle[device]);
      if (x.DeviceEnrollment) assert.equal(device, x.DeviceEnrollment[0].category);
      x.deviceName = deviceTitle[device];
      reconcile(x, c.allKeys);
    }
    accountSummary.push({
      period: p,
      accounts: base.length,
      people: new Set(base.map((x) => x.staff)).size,
      total: context.total,
    });
    const groups = new Map();
    if (c.dim === 'T') {
      for (const tree of Object.keys(treeTitle)) {
        const subset = scopeSet(c, p, tree);
        groups.set(
          treeTitle[tree],
          base.filter((x) => subset.has(x.acct)),
        );
      }
    } else {
      for (const x of base) {
        const group =
          c.dim === 'E'
            ? identifier(staff.get(x.staff))
            : c.dim === 'D'
              ? x.deptName
              : c.dim === 'V'
                ? x.deviceName
                : c.dim === 'A'
                  ? 'Line ending ' + x.acct.slice(-4)
                  : c.spec.name;
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(x);
      }
    }
    for (const [name, items] of groups) {
      if (!grouped.has(name))
        grouped.set(name, {
          name,
          key: c.dim === 'E' ? staff.get(items[0].staff).staffNo : name,
          v: [],
          counts: [],
          homes: [],
        });
      const entry = grouped.get(name);
      entry.v[i] = Object.fromEntries(c.allKeys.map((k) => [k, fields[k].fn(items, context)]));
      entry.counts.push(items.length);
      entry.homes.push([...new Set(items.map((x) => x.deptName))].sort());
    }
  }
  const candidates = [...grouped.values()];
  for (const r of candidates) {
    assert.equal(r.v.filter(Boolean).length, c.periods.length, 'unmatched cohorts');
    r.diff = {};
    if (r.v.length >= 2)
      for (const k of c.allKeys)
        if (typeof r.v[0][k] === 'number' && typeof r.v[1][k] === 'number') r.diff[k] = r.v[0][k] - r.v[1][k];
  }
  const sort = (r) => (c.cmp ? r.diff : r.v[0])[c.order[1]];
  const filtered = candidates.filter(
    (r) => c.tests.every((t) => pass(t, r)) && (!c.cmp || (c.asc ? sort(r) < 0 : sort(r) > 0)),
  );
  if (['E', 'D'].includes(c.dim))
    filtered.sort((a, b) => (c.asc ? 1 : -1) * (sort(a) - sort(b)) || a.key.localeCompare(b.key, 'en-US'));
  if (c.dim === 'A' || c.dim === 'V')
    filtered.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const result = filtered.slice(0, c.limit || Infinity);
  assert(new Set(result.map((r) => r.name)).size === result.length);
  return {
    mode,
    needed,

    audit: { text, extra, hit, accounts: accountSummary, recordCount: records.length },
    sourceCount: records.length,

    raw: result,
    matched: filtered.length,
    candidateCount: candidates.length,
  };
}
function reconcile(row, enabled) {
  const v = (k) => fields[k].fn([row]);
  const identities = [
    ['bill', 'detail', 'fees', 'summary'],
    ['tax', 'taxsum', 'taxlines', 'taxfield'],
    ['disc', 'disctotal', 'discfee'],
    ['write', 'writerow', 'wrAR'],
    ['used', 'debit'],
    ['paid', 'paydetail', 'payevent'],
    ['refund', 'refundrow', 'fulfilled'],
    ['transfer', 'transferrow'],
    ['adjust', 'adjustrow'],
    ['disputed', 'disputeline'],
    ['base', 'plan', 'rent', 'monthly'],
    ['open', 'receivable'],
    ['balance', 'bucket'],
  ];
  for (const keys of identities) {
    const active = keys.filter((k) => enabled.includes(k));
    if (active.length > 1)
      for (const k of active.slice(1)) {
        assert.equal(v(k) + 0, v(active[0]) + 0, 'reconcile ' + k);
      }
  }
  for (const [k, ...parts] of [
    ['bill', 'base', 'out', '-disc', 'tax'],
    ['bill', 'net', 'tax'],
    ['bill', 'netpaid', 'open'],
    ['quota', 'used', 'free'],
    ['balance', 'main', 'bonus'],
    ['limit', 'initial', 'temp'],
    ['tax', 'taxbase', 'taxextra', '-taxdisc'],
  ]) {
    if (![k, ...parts].every((x) => enabled.includes(x.replace('-', '')))) continue;
    assert.equal(
      v(k),
      parts.reduce((s, x) => s + (x.startsWith('-') ? -v(x.slice(1)) : v(x)), 0),
      'reconcile ' + k,
    );
  }
}

export async function answer(store, c) {
  try {
    const data = await execute(store, c);
    const output = render(c, data);
    return { output, audit: data.audit };
  } catch (error) {
    console.error('data verification', error.name, String(error.message).slice(0, 95));
    return {
      output: {
        status: 'REVIEW',
        code: 'EVIDENCE',
        message: 'The records did not reconcile. A finance review is required.',
      },
      audit: { error: error.name },
    };
  }
}
