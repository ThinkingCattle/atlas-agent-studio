import { fields, format } from './metrics.mjs';
import { treeTitle, deviceTitle } from './scope.mjs';
import { current } from './time.mjs';
import { ontology } from '../src/stores.mjs';
const day = ontology.snapshot.slice(6, 8);
const dims = { '-': '合计', D: '部门', E: '员工', V: '设备类型', T: '组织口径', A: '结算户' };
export function render(c, d) {
  const { metrics, periods, spec, dim, order, asc, cmp, limit, tests } = c;
  const primary = order[1],
    rows = d.rows,
    first = d.raw[0],
    label = fields[primary].label;
  const notes = [
    spec.name +
      ' · ' +
      (dim === 'T' ? '三种口径' : treeTitle[spec.tree]) +
      (spec.device ? ' · ' + deviceTitle[spec.device] : ''),
    (c.implicit ? '默认账期 ' : '') +
      periods.map((p) => (p === current ? p + ' 截至' + day + '日暂计' : p)).join(' 对比 '),
  ];
  if (periods.length > 1 && periods.includes(current)) notes.push('本期未封账，与整月比较，不能当作同期增幅');
  if (!rows.length) notes.push('所选条件下没有匹配记录');
  else if (dim === '-') {
    const v = first.v[0],
      diff = first.diff;
    if (diff.bill !== undefined && ['base', 'out', 'disc', 'tax'].every((k) => k in diff)) {
      const parts = { base: diff.base, out: diff.out, disc: -diff.disc, tax: diff.tax };
      if (Object.values(parts).reduce((a, b) => a + b, 0) !== diff.bill) throw Error('delta mismatch');
      notes.push(
        '含税账单从' +
          format('bill', first.v[1].bill) +
          '到' +
          format('bill', v.bill) +
          '，' +
          (diff.bill > 0 ? '增加' : diff.bill < 0 ? '减少' : '持平') +
          format('bill', Math.abs(diff.bill)),
      );
      notes.push(
        '差额构成 ' +
          Object.entries(parts)
            .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
            .map(([k, n]) => (k === 'disc' ? '优惠影响' : fields[k].label) + format(k, n, true))
            .join('，') +
          '。仅按账项解释，未确认行为原因',
      );
    } else
      notes.push(
        metrics
          .map(
            (k) =>
              fields[k].label +
              ' ' +
              rows[0].values.map((x) => x[k]).join(' / ') +
              (rows[0].delta[k] ? '（差 ' + rows[0].delta[k] + '）' : ''),
          )
          .join('，'),
      );
    if (c.budget !== undefined)
      notes.push(v.budget < 0 ? '已超预算 ' + format('bill', -v.budget) : '未超预算');
    if (periods.length === 3 && v.bill !== undefined)
      notes.push(first.v.every((x, i) => !i || first.v[i - 1].bill > x.bill) ? '逐月增加' : '没有逐月增加');
  } else {
    if ('ED'.includes(dim))
      notes.push(
        '按' +
          dims[dim] +
          '汇总，按' +
          label +
          (cmp ? '变化额' : '') +
          (asc ? '升序' : '降序') +
          '，共匹配 ' +
          d.matched +
          ' 项' +
          (limit ? '，取前 ' + limit + ' 项' : ''),
      );
    if (dim === 'E') notes.push('一人多卡合并，同值按工号排序');
    notes.push(
      rows
        .slice(0, 10)
        .map((r, i) => i + 1 + '. ' + r.name + ' ' + (cmp ? r.delta[primary] : r.values[0][primary]))
        .join('，'),
    );
  }
  if (metrics.includes('gbcost')) notes.push('1 GB 按 1024 MB，综合成本包含固定费用');
  if (metrics.includes('disputed')) notes.push('异议不自动抵扣应付金额');
  if (metrics.includes('gap')) notes.push('余缺为本金减未清金额，负值表示缺口');
  const out = {
    status: 'COMPLETE',
    mode: d.mode,
    metric: primary,
    periods,
    tree: spec.tree,
    subject: spec.name,
    device: spec.device,
    verified: d.sourceCount,
    group: dim,
    order,
    filters: tests,
    limit,
    metrics,
    matched: d.matched,
    rows,
    message: notes.join('。') + '。',
  };
  if (dim === '-' && rows.length && periods.length === 1 && metrics.length === 1) {
    const unit = fields[primary].unit;
    out.value = unit ? rows[0].values[0][primary].slice(0, -unit.length) : rows[0].values[0][primary];
    out.unit = unit;
  }
  return out;
}
