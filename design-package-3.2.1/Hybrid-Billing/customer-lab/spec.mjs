import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { identity as id, bindScope, trees, units } from '../src/org.mjs';
import { fields, amount, format } from './metrics.mjs';
import assert from 'node:assert/strict';
export const root = fileURLToPath(new URL('.', import.meta.url));
export const get = (f) => fs.readFileSync(root + f, 'utf8');
export const put = (f, d) =>
  fs.writeFileSync(root + f, typeof d === 'string' ? d : JSON.stringify(d, null, 2) + '\n');
export const modes = { A: 'ACCOUNT', G: 'GROUP', O: 'OPV' };
export const treeTitle = { ACCOUNT: '付费账户层级', GROUP: '协作群', OPV: '管理视图' };
export const deviceTitle = { COPE: '公司配机', BYOD: '自带设备' };
export const periodTitle = (p) =>
  p === '2026-12' ? '12月18日暂计' : p.slice(0, 4) + '年' + Number(p.slice(5)) + '月';
export const dept = new Map(units.map((x) => [x.id, x.name]));
export const staff = new Map(id.employees.map((x) => [x.id, x]));
const labels = {
  东区: 0,
  销一: 1,
  研一: 2,
  研二: 3,
  客成: 4,
  运维: 5,
  采购: 6,
  财务: 7,
  市场: 8,
  西南: 9,
  技术: 10,
  综合: 11,
};
export const identifier = (x) => (x.name === '陈晨' ? x.name + '（' + x.staffNo + '）' : x.name);
function parseScope(spec) {
  const [label, org = 'A', dev] = spec.split(':');
  const device = { B: 'BYOD', C: 'COPE' }[dev],
    tree = modes[org];
  assert(tree && (!dev || device));
  let subject = id.tenant,
    name = id.org,
    scope = 'tenant';
  if (label in labels) {
    const unit = units[labels[label]];
    subject = unit.id;
    name = unit.name;
    scope = 'dept';
  } else if (label !== '*') {
    const x =
      label === '陈晨东'
        ? id.employees[0]
        : label === '陈晨研'
          ? id.employees[19]
          : id.employees.find((x) => x.labels.includes(label));
    assert(x, label);
    subject = x.id;
    name = identifier(x);
    scope = 'staff';
  }
  return { name, subject, scope, tree, device };
}
const dims = {
  '-': '所选范围合计',
  A: '分结算户',
  D: '按部门',
  E: '按员工',
  V: '按设备类型',
  T: '三种组织口径',
};
let section,
  n = 0;
export const cases = get('questions.txt')
  .trim()
  .split(/\r?\n/)
  .flatMap((line) => {
    if (!line.trim()) return [];
    if (line.startsWith('#')) {
      section = line.substring(2);
      return [];
    }
    const [plan, message, note, ask, follow] = line.split('|');
    const cid = 'U' + String(++n).padStart(3, '0');
    const general = { id: cid, section, message, note, ask, follow };
    if (plan.startsWith('!')) {
      const [status, code] = plan.slice(1).split(' ');
      return { ...general, status, code, level: '需判断' };
    }
    const [months, subject, group, keys, ...ops] = plan.split(' ');
    const spec = parseScope(subject);
    const periods = months.split('/').map((v) => (v === '25' ? '2025-12' : '2026-' + v));
    const dim = group[0],
      limit = Number(group.slice(1)) || 0;
    const metrics = keys.split(',');
    const opsList = ops.map((o) => o.split(':'));
    const order = opsList.find(([t]) => ['u', 'd', 'low', 'asc'].includes(t)) || ['desc', metrics[0]];
    const tests = opsList.filter((x) => x !== order);
    const cmp = ['u', 'd'].includes(order[0]),
      asc = ['low', 'asc', 'u'].includes(order[0]);
    const allKeys = [
      ...new Set([
        ...metrics,
        ...tests.map(
          ([t, k]) =>
            ({ lateOnly: 'late', onlyone: 'lines', multi: 'lines', usageDown: 'usage', billDown: 'bill' })[
              t
            ] || k,
        ),
      ]),
    ];
    assert(allKeys.every((k) => fields[k]) && order[1] in fields && dim in dims, cid + ' ' + plan);
    const filterText = tests.map(
      ([t, k, v]) =>
        ({
          multi: '多户员工',
          onlyone: '单户员工',
          usageDown: '流量较前期下降',
          billDown: '账单较前期下降',
          lateOnly: '有延期节点',
          positive: fields[k]?.label + ' > 0',
          negative: fields[k]?.label + ' < 0',
          zero: fields[k]?.label + ' = 0',
        })[t] || fields[k].label + ' ' + { gt: '>', ge: '≥', lt: '<' }[t] + ' ' + format(k, +v),
    );
    if (cmp) filterText.push(asc ? '只保留减少项' : '只保留增长项');
    const grouped = ['D', 'E'].includes(dim);
    const calc = grouped
      ? [
          dims[dim],
          ...filterText,
          fields[order[1]].label + (cmp ? '变化额' : '') + (asc ? '升序' : '降序'),
          limit ? '最多 ' + limit + ' 项' : '全部列出',
        ].join(' · ')
      : dims[dim];
    const level = follow
      ? '需判断'
      : cmp ||
          tests.length ||
          dim === 'T' ||
          (periods.length > 1 && metrics.length > 2) ||
          keys.includes('dependency')
        ? '分析决策'
        : grouped || dim !== '-' || metrics.length > 1
          ? '联合核对'
          : '直接问账';
    return {
      ...general,
      status: follow ? 'CLARIFY' : 'COMPLETE',
      periods,
      spec,
      metrics,
      allKeys,
      order,
      dim,
      limit,
      cmp,
      asc,
      tests,
      calc,
      level,
    };
  });
assert.equal(cases.length, 240);
assert.equal(new Set(cases.map((c) => c.message)).size, cases.length);
export function scopeSet(c, p, tree = c.spec.tree) {
  return bindScope({ ...c.spec, tree, periods: [p] })[0].selected;
}
