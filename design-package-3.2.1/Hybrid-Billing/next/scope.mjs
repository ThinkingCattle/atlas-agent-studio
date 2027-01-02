import { identity as id, units, bindScope } from '../src/org.mjs';
export const identifier = (x) =>
  id.employees.filter((e) => e.name === x.name).length > 1 ? x.name + '（' + x.staffNo + '）' : x.name;
export const scopeSet = (c, p, tree = c.spec.tree) =>
  bindScope({ ...c.spec, tree, periods: [p] })[0].selected;
export const treeTitle = { ACCOUNT: '付费账户层级', GROUP: '协作群', OPV: '管理视图' };
export const deviceTitle = { COPE: '公司配机', BYOD: '自带设备' };
export const ask = (code, message) => ({ status: 'CLARIFY', code, message });
export const review = (code, message) => ({ status: 'REVIEW', code, message });
const aliases = (entries) =>
  entries
    .flatMap((x) =>
      [...new Set([...x.labels, x.name, ...(x.staffNo ? [x.staffNo] : [])])].map((label) => ({
        x,
        label: label.toLowerCase(),
      })),
    )
    .sort((a, b) => b.label.length - a.label.length);
function resolve(text, entries) {
  const spans = [],
    out = new Map();
  for (const { x, label } of aliases(entries)) {
    const i = text.indexOf(label);
    if (i < 0) continue;
    if (spans.some(([a, b]) => i >= a && i + label.length <= b && b - a > label.length)) continue;
    spans.push([i, i + label.length]);
    out.set(x.id, x);
  }
  return [...out.values()];
}
export function scope(s, periods, profile) {
  const group = /群树|群组|工作群|按群|群里|协作群|用户群/.test(s),
    opv = /管理(?:视图|线|报表|口径)|组织视图|opv|经理.{0,8}名下/.test(s);
  const account = /账户树|付费层级|结算树|按账户|按财务/.test(s);
  const compareTrees = group && opv && /财务|账户|三种|三个/.test(s);
  if (+group + +opv + +account > 1 && !compareTrees)
    return ask('TREE', '采用财务账户、协作群还是管理报表口径？');
  const tree = compareTrees ? 'ACCOUNT' : group ? 'GROUP' : opv ? 'OPV' : id.defaultTree;
  const own = /byod|自带|自备|自己带|个人带|私机/.test(s),
    issued = /cope|配机|配发机|(?:公司|单位|企业|公家)配|配发的?手机|公机/.test(s);
  const device = own === issued ? undefined : own ? 'BYOD' : 'COPE';
  const names = resolve(s, id.employees);
  let q = s.replace(
    /财务(?:的分法|会上|给的|说的|写|做掉|从明细|逐笔|、协作)|给财务|让财务|和采购谈|财务口径|按财务|向财务/g,
    '',
  );
  for (const [alias, canonical] of Object.entries(profile.units)) q = q.replaceAll(alias, canonical);
  let depts = resolve(q, units);
  if (names.length > 1 && depts.length === 1) {
    const a = scopeSet({ spec: { scope: 'dept', subject: depts[0].id, tree } }, periods[0]);
    const narrowed = names.filter((x) =>
      [...scopeSet({ spec: { scope: 'staff', subject: x.id, tree } }, periods[0])].some((ac) => a.has(ac)),
    );
    if (narrowed.length === 1) names.splice(0, names.length, ...narrowed);
  }
  if (names.length > 1) return ask('PERSON', '请补充员工所属部门或工号，避免同名合并。');
  if (names.length && depts.length && !/调去|调动|可见|看得见|挂在|两边/.test(s)) {
    if (
      depts.length > 1 ||
      periods.some((p) => {
        const d = scopeSet({ spec: { scope: 'dept', subject: depts[0].id, tree } }, p);
        return [...scopeSet({ spec: { scope: 'staff', subject: names[0].id, tree } }, p)].some(
          (a) => !d.has(a),
        );
      })
    )
      return ask('MEMBER', '员工和部门归属未完全匹配，请明确按员工还是按部门查。');
  }
  if (!names.length && depts.length > 1)
    return ask('DEPT', '请确认部门范围，' + depts.map((x) => x.name).join('、') + ' 中要看哪个？');
  const x = names[0] || depts[0],
    scope = names.length ? 'staff' : x ? 'dept' : 'tenant';
  if (
    !x &&
    !/我们部门|我们组|我部门/.test(q) &&
    /(?:部|处|站|组|区|中心|分公司|团队)(?:的|上月|上个|上期|本月|这月|这个月|[0-9]+月)|(?:老|小)[赵钱孙李周吴郑王刘张陈]|[王李赵吴孙刘黄陈张](?!作废)([\u4e00-\u9fa5]{1,2})(?:的|上月)|[a-z]+部|那个人的|他的费用|她的账|我们部门|我们组|我司以外|我部门|这位员工|尾号|工号|那个同事|这家客户|那家客户|指定客户/.test(
      q.replace(
        /(?:各|哪些|每个|哪个|几个|所有|[一二三四五六七八九十0-9]+个)(?:部门|团队)|全部|总部|最后合计|审计|好几张卡|上个月的|各组|分组/g,
        '',
      ),
    )
  )
    return ask('UNKNOWN_SCOPE', '未能唯一定位对象，请提供企业目录中的部门名或员工工号。');
  return {
    spec: {
      name: names.length ? identifier(x) : x?.name || id.org,
      scope,
      subject: x?.id || id.tenant,
      tree,
      device,
    },
    compareTrees,
    compareDevices: own && issued,
  };
}
