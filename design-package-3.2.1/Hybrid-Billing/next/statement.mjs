// A second ledger adapter, independent of the 56-account demonstration.
import { DuckDBInstance } from '@duckdb/node-api';
import { json } from '../src/io.mjs';
import { normalize, guard, deny } from './plan.mjs';
import { ask, review } from './scope.mjs';
import { time } from './time.mjs';
const source = json('next/S01.json');
export const tenant = source.tenant;
export const regions = Object.keys(source.history[source.grant.periods[0]]);
export function parseStatement(q, dept) {
  const s = normalize(q),
    stop = guard(s);
  if (stop) return stop;
  const found = regions.filter((x) => s.includes(x));
  if (found.length > 1) return ask('REGION', '请指定一个结算范围。');
  if (
    !found.length &&
    /区|分部|中心|分公司|客户|员工|部门|团队/.test(s.replace(/本部门|我们部门|当前部门/g, ''))
  )
    return ask('REGION', '该账本只覆盖已授权的集团或地区。');
  const org = found[0] || dept || regions[0];
  if (dept && dept !== regions[0] && dept !== org) return deny('SCOPE', '超出本部门权限。');
  const t = time(s);
  if (t.status) return t;
  const periods = t.periods;
  if (!periods.every((p) => source.grant.periods.includes(p)) || periods.length > 2)
    return review('PERIOD', '封账账本不包含所需完整月份。');
  if (/退款|支付|用量排名|流量|欠款|员工|折扣|税额|每人/.test(s))
    return review('METRIC', '此快照仅包含已封账的含税费用及其构成。');
  if (!/账|费|贵|便宜|差|花|开销|扣|多少钱|收了|多少|对比/.test(s))
    return ask('METRIC', '是否要核对账单金额？');
  return { org, periods, implicit: t.implicit };
}
const fmt = (n) => (n / 100).toFixed(2);
const cents = (s) => Math.round(Number(s) * 100);
export async function openStatement(data = source) {
  const db = await DuckDBInstance.create(':memory:'),
    sql = await db.connect();
  await sql.run(
    'CREATE TABLE items(tenant VARCHAR, period VARCHAR, acct VARCHAR, doc VARCHAR, gross INT, label VARCHAR, cents INT)',
  );
  for (const r of data.records.filter((x) => x.final && x.current)) {
    if (r.currency !== data.currency || r.tax !== data.tax) throw Error('CURRENCY');
    for (const l of r.lines)
      await sql.run('INSERT INTO items VALUES (?,?,?,?,?,?,?)', [
        r.tenant,
        r.period,
        r.account,
        r.id + '@' + r.version,
        cents(r.total),
        l.kind,
        cents(l.amount),
      ]);
  }
  await sql.run('SET enable_external_access=false');
  const close = async () => {
    sql.closeSync();
    db.closeSync();
  };
  async function query({ org, periods, implicit }) {
    const audit = [],
      buckets = [];
    let partial = false;
    for (const period of periods) {
      const accounts = data.history[period][org];
      if (
        !data.grant.active ||
        !data.grant.orgs.includes(org) ||
        !accounts.every((a) => data.grant.accounts.includes(a))
      )
        throw Error('SCOPE');
      const text =
        'SELECT * FROM items WHERE tenant=? AND period=? AND acct IN (' +
        accounts.map(() => '?').join(',') +
        ') ORDER BY acct, label';
      const rows = (await sql.runAndReadAll(text, [data.tenant, period, ...accounts])).getRowObjects();
      audit.push({ text, period, count: rows.length });
      const entries = [],
        parts = {};
      for (const a of accounts) {
        const lines = rows.filter((r) => r.acct === a);
        if (!lines.length) {
          partial = true;
          continue;
        }
        const [first] = lines;
        if (
          new Set(lines.map((r) => r.label)).size !== lines.length ||
          lines.some((r) => r.doc !== first.doc || r.gross !== first.gross) ||
          lines.reduce((v, r) => v + r.cents, 0) !== first.gross
        )
          return {
            audit,
            output: { status: 'REVIEW', code: 'CONFLICT', message: '同户凭据冲突或费用分项无法勾稽。' },
          };
        entries.push({
          account: a,
          amount: fmt(first.gross),
          receipt: first.doc,
          lines: Object.fromEntries(lines.map((r) => [r.label, fmt(r.cents)])),
        });
        for (const r of lines) parts[r.label] = (parts[r.label] || 0) + r.cents;
      }
      buckets.push({ period, coverage: entries.length + '/' + accounts.length, entries, parts });
    }
    let delta;
    if (!partial && buckets.length === 2) {
      const [a, b] = buckets.map((x) => x.parts);
      delta = Object.fromEntries(
        [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, fmt((a[k] || 0) - (b[k] || 0))]),
      );
      delta.total = fmt(Object.values(delta).reduce((v, x) => v + cents(x), 0));
    }
    for (const b of buckets) {
      if (!partial) b.total = fmt(Object.values(b.parts).reduce((a, v) => a + v, 0));
      delete b.parts;
    }
    const statementStatus = partial ? 'PARTIAL' : 'OK';
    const message = [
      statementStatus,
      org,
      'CNY 含税',
      data.snapshot,
      implicit ? '默认最近封账月' : '',
      ...buckets.map(
        (b) =>
          b.period +
          ' 覆盖 ' +
          b.coverage +
          (b.total ? ' 合计 ' + b.total + ' 元' : '') +
          ' ' +
          b.entries
            .map(
              (e) =>
                '账户 ' +
                e.account +
                ' ' +
                e.amount +
                ' 元，凭据 ' +
                e.receipt +
                ' ' +
                Object.entries(e.lines)
                  .map(([k, v]) => k + ' ' + v)
                  .join('，'),
            )
            .join(' '),
      ),
      partial
        ? '仅列核实记录，缺账不按零计算，暂不提供总额或差额。'
        : delta
          ? '后期减前期 ' +
            delta.total +
            ' 元，' +
            Object.entries(delta)
              .filter(([k]) => k !== 'total')
              .map(([k, v]) => k + ' ' + v)
              .join('，') +
            (+delta.待归类 ? '。待归类金额暂无法解释。' : '')
          : '',
    ]
      .filter(Boolean)
      .join('。');
    return {
      audit,
      output: {
        status: 'COMPLETE',
        statementStatus,
        periods,
        subject: org,
        tree: 'ACCOUNT',
        mode: 'STATEMENT_SQL',
        metric: 'bill',
        verified: audit.length,
        buckets,
        ...(delta ? { delta } : {}),
        message,
      },
    };
  }
  return { query, close };
}
