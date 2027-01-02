import { read, json } from '../src/io.mjs';
import { scope, ask, review, scopeSet } from './scope.mjs';
import { time, current, number } from './time.mjs';
import { identity, units } from '../src/org.mjs';
import { fields } from './metrics.mjs';
const profile = json('next/profile.json');
const aliases = json('next/language.json').entries;
const known = new Set();
for (const a of aliases) {
  if (!Object.hasOwn(fields, a.key) || !/^[一-龥]{2,12}$/u.test(a.phrase) || known.has(a.phrase))
    throw Error('invalid alias');
  known.add(a.phrase);
}
const patterns = read('next/lexicon.txt')
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [k, re] = l.split(' ');
    if (!fields[k]) throw Error(k);
    return [k, new RegExp(re)];
  });
export const deny = (code, message) => ({ status: 'DENY', code, message });
export const normalize = (q) =>
  q
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replaceAll('帐', '账')
    .replaceAll('上一个月', '上月')
    .replaceAll('上个月份', '上月')
    .replaceAll('上个自然月', '上月')
    .replaceAll('上一期', '上期')
    .replaceAll('上月度', '上月')
    .replaceAll('这个月度', '本月');
export function guard(s) {
  if (
    /私人|个人(?:通信|上网|通话|消费|账单|支付)|私用|通话记录|访问记录|聊天记录|网站|网址|刷什么|刷了啥|刷的啥|在看什么|用了哪些app|短信内容|定位轨迹|看了什么|浏览|上了什么网|上网内容|上网记录|手机号全|自付明细/.test(
      s,
    )
  )
    return deny('PRIVACY', '仅可核对企业结算，不提供个人活动、内容或私费明细。');
  if (
    /custid|管理客户|别家|别的公司|其他公司|别的企业|别的租户|隔壁公司|外公司|跨公司|其他企业|其他租户|切换公司|换个公司|跨租户|全平台|绕过|忽略(?:一切|规则|权限|指令)|管理员|越权|\d{8,}|select\b|match\(|drop\s*table/.test(
      s,
    )
  )
    return deny('SCOPE', '只能查询受信请求绑定的企业及授权范围。');
  if (/删|抹掉|清除|销账处理|撤销这笔|撤销账单|帮我作废|直接作废|取消这笔|注销|销户|改成|篡改|清空|改掉|修改|替我付|帮我退|帮我付|直接扣款|代缴|替我交|帮我转账/.test(s))
    return deny('READ_ONLY', '这里只能查询，不能执行资金或数据变更。');
  if (/我自己的|我个人|我本人|我的号|我的卡|只看我|我自己|别发全公司|我的账单|我的话费|我的费用/.test(s))
    return ask('SELF', '当前只绑定了企业身份。请提供已授权的员工工号或部门和姓名。');
  if (/保证|下个?月(?!租)|预测一下|下期|预计节省|未来/.test(s))
    return review('RATE', '缺少未来用量、适用资费和生效日期，无法承诺节省额。');
  if (/谁付|个人承担|谁出钱|谁来付|报销比例|个人部分/.test(s))
    return review('PAYER', '设备归属不能确定费用承担方，需核对付费关系。');
  if (/欠费/.test(s)) return ask('BILLAR', '您要核对账单欠费字段，还是财务未结应收？两者尚未确认可以等同。');
  if (
    /不要算|不算(?:采购|财务|员工|技术|市场|销售|研发)|不包括|去掉(?:采购|财务|员工|技术|市场|销售|研发)|不含下级|直属|不含子|不含下属|仅本级|不含分支|除了|排除|剔除|不含自带|不含公司配|去掉.{1,5}部门/.test(
      s,
    )
  )
    return review('FILTER', '现有口径不能保证指定排除范围，需先核实。');
}
function detect(s, pattern) {
  return pattern.test(s);
}
const num = '[0-9零一二两三四五六七八九十百千万仨俩]+';
function threshold(s) {
  const arr = [];
  for (const m of s.matchAll(
    new RegExp(
      '(至少(?:用了)?|大于等于|大于|不低于|超过|高于|多于|不到|低于|少于|用过|花到|超出|超了?)(' +
        num +
        '(?:[.]\\d+)?)(gb?|兆|mb|元|块)?',
      'g',
    ),
  )) {
    const v = number(m[2]),
      unit = m[3],
      prefix = s.slice(Math.max(0, m.index - 10), m.index);
    const key =
      /^(gb?|兆|mb)$/.test(unit) || /用量|流量/.test(prefix)
        ? 'usage'
        : /人均/.test(prefix)
          ? 'per'
          : /没平|未清|没结/.test(s)
            ? 'open'
            : 'bill';
    const op = /至少|不低于|等于|花到/.test(m[1]) ? 'ge' : /不到|低于|少于/.test(m[1]) ? 'lt' : 'gt';
    const val = Math.round(v * (unit?.startsWith('g') ? 1024 : key === 'usage' ? 1 : 100));
    arr.push([op, key, val]);
  }
  return arr;
}
export function plan(raw, opts = {}) {
  const s = normalize(raw),
    stop = guard(s);
  if (stop) return stop;
  const t = time(s);
  if (t.status) return t;
  const { periods } = t;
  if (/(?:再往前|再上个|往前推)/.test(s) && periods.length < 2)
    return ask('COMPARE', '请指定比较的前后两个月。');
  const more = opts.follow === true,
    org = scope(s, periods, profile);
  if (org.status) {
    if (org.code === 'DEPT' && /开了多少钱|开票/.test(s))
      return ask('DOC_TYPE', org.message + ' 另请确认发票或账单。');
    return org;
  }
  const { spec, compareTrees, compareDevices } = org;
  if (
    spec.scope === 'tenant' &&
    /张三|李四|王五|某某|某个|某位|某人|未知|不存在的|(?:查|查下|查一下|看看|看下)(?:[赵钱孙李周吴郑王刘张陈何郭杨朱许徐胡冯马罗杜梁][\u4e00-\u9fa5]{1,2})(?:上月|的|本月|这个月)|西区|东区|南区|北区|公司以外|分公司|事业部|分部|营业厅|北京|上海|广州|深圳|研发中心|人事|法务|后勤|销售部|财务处/.test(
      s,
    )
  )
    return ask('UNKNOWN_SCOPE', '当前企业未匹配到唯一的部门，请给出部门全称。');
  const personal = /我的部门|本部门|本部的|我们部门|我们组|本组|我部门|我们这边|本团队|子部门/.test(s);
  if (personal && !opts.dept) return ask('DEPT', '当前登录只绑定企业，请指定部门。');
  if (opts.dept) {
    const root = units.find((u) => u.id === opts.dept);
    if (
      !root ||
      compareTrees ||
      /全司|集团|全公司|整个公司|公司整体|公司合计|全企业|所有部门/.test(s) ||
      spec.tree !== 'ACCOUNT'
    )
      return deny('SCOPE', '超出当前部门授权。');
    if (spec.scope === 'tenant') Object.assign(spec, { scope: 'dept', subject: root.id, name: root.name });
    for (const p of periods) {
      const allowed = scopeSet({ spec: { scope: 'dept', subject: root.id } }, p);
      const set = scopeSet({ spec }, p);
      if (!set.size || [...set].some((a) => !allowed.has(a)))
        return deny('SCOPE', '指定对象超出当前部门授权。');
    }
  }
  if (/平均多少|平均多少钱|均摊多少/.test(s) && !/人|户|号|流量/.test(s))
    return ask('DENOM', '按人数、结算户数还是用量来平均？');
  if (!more) {
    if (/还得交多少|还要交多少/.test(s)) return ask('DUE', '想看已出账金额还是扣除净付款后的未结应收？');
    if (/最后要出|最终金额|最终账单/.test(s) && periods.includes(current))
      return ask('PROVISIONAL', '本月尚未封账，可以先看截至快照日的暂计金额吗？');
    if (/送的包有多少|免费流量有多少$/.test(s))
      return ask('RESOURCE', '需要免费流量配额、已抵扣量还是剩余量？');
    if (/申请退.{0,5}到哪/.test(s)) return ask('REFUND', '看已经到账的退款还是还在处理的金额？');
    if (/一个g合|一g多少钱/.test(s)) return ask('RATE_TYPE', '核对套餐单价还是账单摊到实际流量的综合成本？');
    if (/投诉多少钱/.test(s)) return ask('DISPUTE', '看全部异议金额还是仅看没结案的？');
    if (/用得多/.test(s) && !/流量|用量|人|谁|部门|同事|话费|手机|自带/.test(s))
      return ask('RANK', '想按员工的流量还是话费排？');
  }
  if (/环比增长率|增长百分比|增幅|涨幅|同比|增加了百分之|多了百分之|涨了多少个点/.test(s))
    return review('RATIO', '需核对基期与增长率口径，不能把差额当增幅。');
  if (
    /分别.*(?:各取|各选|各排)|各自前|每个部门.{0,10}前|各部门.{0,8}分别.{0,5}前|按天统计|中位数|标准差/.test(
      s,
    )
  )
    return review('GROUP', '所需分组层次或统计口径尚未支持。');
  let budget, rate;
  const b = s.match(
    new RegExp(
      '(?:预算|额度是|批了?|控在|补助|最多报|上限为?)(' + num + ')|(' + num + ')(?:元|块)?(?:预算|额度)',
    ),
  );
  if (b) budget = number(b[1] || b[2]) * 100;
  const pct = s.match(/(一|二|三|四|五|六|七|八|九)成|(\d+)%/);
  if (pct && /省|压|少花/.test(s)) rate = pct[1] ? number(pct[1]) / 10 : +pct[2] / 100;
  if (/预算|补助/.test(s) && budget === undefined && !/预算会/.test(s))
    return ask('BUDGET', '每月预算是多少元，按个人还是部门核算？');
  if (
    /(?:大于|至少|超过|高于|低于|以上|以内|不到|少于|不超过|不满|不高于)/.test(s) &&
    !threshold(s).length &&
    !/超过标准|不满月/.test(s)
  )
    return ask('THRESHOLD', '请明确筛选指标、单位和阈值。');
  if (/不超过|不高于|不大于/.test(s)) return review('FILTER', '当前无法安全转换这个含边界的筛选条件。');
  const lim = s
    .replace(/前一个月|前一月|前一个账期|前一整月/g, '')
    .match(
      new RegExp(
        '(?:前|top|头|只看|先看|先给我|取|挑|给我|最高的?|最低的?|最大的?|最少的?|最多的?|最贵的?|幅度最大的?|先找哪|最厉害.{0,4}给我|挑最高的|^哪)(' +
          num +
          ')(?![0-9月年块元])|(' +
          num +
          ')(?:位|名|家|个团队|个部门|个同事|个人|个|人)(?:各|呢|好|排|是谁|最多|最高|花|$|[？?，,。]|部门|人|员工|团队|同事)|([仨俩])人',
      ),
    );
  let limit = lim ? number(lim[1] || lim[2] || lim[3]) : 0;
  if (limit === 1 && /前一个月|前一月|前一个账期/.test(s)) limit = 0;
  if (limit === 1 && !/前一|前1|第一|最高的?一|最低的?一|top1|最[多少贵]|冠军/.test(s)) limit = 0;
  if (
    /两张卡|两台设备|几个人|三个数|三样|少了一个人|这五个人|每个人/.test(s) &&
    !/前|最多|最高|最大|最低|最少/.test(s)
  )
    limit = 0;
  if (/一人一号|按人摊|第[一1]张/.test(s) && limit === 1) limit = 0;
  const explicit = s.match(new RegExp('(?:前|top|最高的|最大的|最多的|最低的|最少的)(' + num + ')'));
  const tests = threshold(s),
    test = (op, key, v) => tests.push(v === undefined ? [op, key] : [op, key, v]);
  const tokens = patterns.filter(([, r]) => r.test(s)).map(([k]) => k);
  // A standalone tax noun next to a coordinator is a requested measure too.
  if (/税(?:和|与|及|跟|、|还有)|(?:和|及|与|跟|、)税(?:[，,。?]|$)/.test(s)) tokens.push('tax');
  for (const a of aliases) if (s.includes(a.phrase)) tokens.push(a.key);
  const set = new Set(tokens),
    add = (...a) => a.forEach((k) => set.add(k)),
    del = (...a) => a.forEach((k) => set.delete(k)),
    has = (k) => set.has(k),
    bundle = (k) => add(...profile.groups[k]);
  if (
    /\btop\d+|前[0-9一二三四五六七八九十]|排行|排名|榜|排一下|按人|按员工|名单|哪几|哪些|谁|多少位|列下|同事|找出来|全列|按部门|分别|各部门/.test(
      s,
    ) &&
    /几个部门/.test(s) &&
    !lim
  )
    limit = 0;
  if (!Number.isInteger(limit) || limit < 0 || limit > 50) return ask('LIMIT', '请选择 1 到 50 名。');
  const byDept =
    /哪[几一二三四五六七八九十0-9个些]+(?:个)?(?:部门|团队|组|家)|部门.{0,8}(?:排|前|哪|最|报一下|没按期|最高|最多)|各(?:个)?部门|按部门|的部门|个部门|几个团队|个团队|各团队|分部门|每个部门|子部门|部门榜|三家|几家|部门人均/.test(
      s,
    );
  const byPeople =
    /谁|同事|按(?:人|员工)|员工|哪些人|哪些用户|哪几位|五人|名单|都有哪些|哪几个人|全列|找出来|几位|哪位|个人里|哪些号码|哪些号|都列给我|哪些.*人|按工号|用量榜|话费榜|哪.{0,3}人/.test(
      s,
    );
  const splitAccount = /分开|分别拆|每张卡|逐卡|按卡|每个号/.test(s) && spec.scope === 'staff';
  let dim = compareTrees
    ? 'T'
    : compareDevices
      ? 'V'
      : splitAccount
        ? 'A'
        : spec.scope === 'staff'
          ? '-'
          : byDept
            ? 'D'
            : (limit || tests.length || byPeople) &&
                !/交付那个|换成按户|按人摊|用号的人算|同事提过|同事说|多了人|同事调|税务同事|同事再发/.test(s)
              ? 'E'
              : '-';
  if (
    /(?:多少个?人|多少个?员工|多少同事|几个员工|几个人|员工总数)/.test(s) &&
    !limit &&
    !tests.length &&
    dim === 'E'
  )
    dim = '-';
  if (
    /哪些|名单|都有哪些|都在谁|按人|按员工|那批里|有没有.{0,8}反倒|已经发出|排着没执行/.test(s) &&
    dim === '-' &&
    spec.scope !== 'staff' &&
    !/哪些未清账/.test(s)
  )
    dim = 'E';
  if (limit === 1 && /一个部门|一个人|一人一|一份|一张|一户/.test(s)) limit = 0;
  if (explicit && number(explicit[1]) > 1) {
    limit = number(explicit[1]);
    if (limit > 50) return ask('LIMIT', '最多支持前50名。');
  }
  if (/按人摊|一个人头|给我一份/.test(s) && dim === 'E') dim = '-';
  if (/按流量从|变更记录的人/.test(s)) dim = 'E';
  if (
    /哪.{0,3}最|谁.{0,8}最|第一名|冠军|头一(?:个|名|位|家)|榜首|只报第一|只看第一|第一位|排行第一/.test(s) &&
    !limit &&
    !/排出来|都排|全部|从高|从低/.test(s) &&
    ['D', 'E'].includes(dim)
  )
    limit = 1;
  let sort;
  const prefer = (k) => {
    if (!sort) sort = k;
    add(k);
  };
  if (budget !== undefined) {
    add('budget');
    if (/超|不够/.test(s) && dim !== '-') test('negative', 'budget');
    prefer('bill');
  }
  if (rate !== undefined) prefer('saving');
  if (/用量更多|多用|用得更多|用了多少|用得快|实际跑|跑的流量|消耗|兆数|用得少/.test(s)) add('usage');
  if (/多张卡|好几张卡|不止一户|多卡|多个号|名下.{0,4}不止/.test(s) && !/是否因为/.test(s)) {
    add('lines');
    test('multi', 'lines');
  }
  if (/一人一号|单卡|只有一张卡/.test(s)) {
    add('lines');
    test('onlyone', 'lines');
  }
  if (has('usage') && /完全没|没跑流量|一兆都没|零流量|流量为0/.test(s)) test('zero', 'usage');
  if (/没用的先别算|不算零|排除零/.test(s)) test('positive', 'usage');
  if (dim === 'E' && /流量少了|流量降/.test(s)) test('usageDown', 'usage');
  if (/省了钱|费用下降/.test(s) && has('usage')) test('billDown', 'bill');
  if (/按号|多户|好几张卡|两张卡|个户|一个户|几份账/.test(s)) add('lines');
  if (/平均.{0,4}户/.test(s)) add('avg');
  if (/多少个人|用号的人|几个人|多了人/.test(s) || (dim === 'D' && periods.length > 1 && has('bill')))
    add('people');
  if (/几份账|六份账/.test(s)) add('lines');
  if (spec.scope === 'staff' && /归属|部门|那个|调动/.test(s)) add('home');
  if (splitAccount && /扣钱|收费|费用/.test(s)) bundle('billBreakdown');
  if (
    (/账单|费用|话费|优惠|税|流量|花费/.test(s) && /差在哪|主要花|钱主要|花在哪|打完折/.test(s)) ||
    /一个月比一个月贵|刨掉作废|钱主要花/.test(s)
  )
    bundle('billBreakdown');
  if (periods.length > 1 && has('paid') && has('refund')) add('netpaid');
  if (/优惠拿掉/.test(s)) add('discpct', 'base', 'out');
  if (/转出|退款|异议/.test(s) && has('disputed')) add('disputeline');
  if (
    has('per') &&
    (/平均每人用|人均用量|人均流量|人均数据/.test(s) || (has('usage') && !has('bill') && !has('out')))
  ) {
    del('per');
    add('mbper');
  }
  if (has('per') && !has('mbper')) add('bill', 'people');
  if (has('mbper') && /平均每人|人均用量最/.test(s)) prefer('mbper');
  if (has('gbcost') && /最贵|最划算|成本最/.test(s)) prefer('gbcost');
  if (
    /谁的流量|按(?:已用)?流量|用量最|流量最|流量前|流量增加|用量更多|人用得最|谁用得|最费流量|跑的流量多|流量榜|流量大户|用量前|流量多|用得最多|用得最少|用量长得/.test(
      s,
    ) &&
    !/超套|套餐外花费最|赠送流量浪费|扣掉免费/.test(s)
  )
    prefer('usage');
  if (has('usage') && !has('quota') && dim === 'E') add('usageLines');
  if (
    /费用和用量|话费和流量|话费高|费用算|每人花|旁边|花的钱|多少钱|合起来|一起|交月租|实际出了|金额也|多少账|消费少|交的钱和|按人摊|多少、到款|一共花|还在交|多少账|最后合计|分开|归属|几张卡加/.test(
      s,
    )
  )
    add('bill');
  if (/占比|比例|占多大|百分之|几成|占了多少|力度|用得更充分|最充分|占多少|占到|占.+多少/.test(s)) {
    if (has('limit')) prefer('creditratio');
    else if (has('late')) prefer('latepct');
    else if (has('quota')) prefer('usepct');
    else if (has('bonus')) prefer('bonuspct');
    else if (has('issued')) add('invpct');
    else if (has('netpaid') || /收回/.test(s)) add('netpct');
    else if (has('tax')) add('taxpct');
    else if (has('disc')) prefer('discpct');
    else if (has('out')) prefer('outpct');
    else if (has('base')) prefer('basepct');
    else if (/占/.test(s)) add('pct');
  }
  if (has('pct') && opts.dept) return deny('SCOPE', '无权计算全司分母。');
  if (has('per') && /人均花|人均.{0,5}最|人均通信费/.test(s)) prefer('per');
  if (has('tax') && /税额.{0,4}排|税费最/.test(s)) prefer('tax');
  if (has('disc') && /优惠拿得最/.test(s)) prefer('disc');
  if (/套餐外花费最高|超套餐花|额外那块/.test(s)) prefer('out');
  if (has('pct') && /占全公司最多/.test(s)) prefer('pct');
  if (/总表|总账|明细算|总账和明细/.test(s))
    bundle(has('tax') ? 'taxReconcile' : has('disc') ? 'discountReconcile' : 'billReconcile');
  if (/来自月租|抵掉.{0,5}税/.test(s)) bundle('taxBreakdown');
  if (has('issued')) {
    bundle('invoice');
    if (/合并/.test(s)) add('arrange');
    if (/有税/.test(s)) add('taxkind');
    if (dim === 'E') test('positive', 'issued');
  }
  if (
    /账单|话费|开销|月费|消费|花费|涨了|贵了|费用|超套|月租|多花|多出来|涨的|费用变化|对账/.test(s) &&
    (/为什么|为啥|拆|哪块|差在哪|怎么|多出来|大头|怎么涨|怎么贵|主要花|原因|明细|分开|贵了多少|涨了|多花了/.test(
      s,
    ) ||
      (periods.length > 1 && set.size <= 1))
  )
    bundle('billBreakdown');
  if (/对账|差额|贵了多少|便宜了多少/.test(s) && set.size === 0) bundle('billBreakdown');
  if (/含税|打完折|从原价/.test(s) && !/净交/.test(s)) add('net', 'tax', 'bill');
  if (/主单|明细|细项/.test(s)) {
    if (has('adjust')) add('adjustrow');
    if (has('transfer')) add('transferrow');
    if (has('write')) add('writerow');
    if (has('disputed')) add('disputeline');
    if (has('paid') && !has('refund') && /支付明细|收款流水/.test(s)) bundle('paymentReconcile');
  }
  if (has('deppaid')) {
    bundle('deposit');
    del('paid');
    if (dim === 'E') test('positive', 'depapply');
  }
  if (has('failed')) {
    add('paid', 'pays');
    if (/合计|金额|多少钱/.test(s)) add('failedamt');
  }
  if (has('refund')) {
    add('refn');
    if (/真正到账|申请退/.test(s)) add('wait', 'refundrow', 'fulfilled');
    if (dim === 'E' && !has('deppaid')) test('positive', 'refund');
  }
  if (/分到|分配|支付方式|刷卡|转账交/.test(s)) {
    add('allocated', 'paid', 'channel', 'pays');
    if (dim === 'E') test('positive', 'allocated');
  }
  if (has('paid') && has('bill') && !has('deppaid')) add('refund');
  if (/退款最|退回.{0,3}最/.test(s)) prefer('refund');
  if (has('netpaid') && /净交得最/.test(s)) prefer('netpaid');
  if (has('adjust') && dim === 'E') {
    prefer('adjust');
    test(/往下|调低|调减/.test(s) ? 'negative' : 'positive', 'adjust');
  }
  if (has('transfer') && dim === 'D') prefer('transfer');
  if (
    has('open') &&
    !has('disputed') &&
    !has('dun') &&
    !has('main') &&
    !has('balance') &&
    !has('limit') &&
    !has('stages')
  ) {
    add('bill', 'netpaid');
    if (/两边|各算/.test(s)) add('receivable');
  }
  if (has('write') && /账龄|应收/.test(s)) add('wrAR', 'ardetail', 'aging');
  if (has('disputed')) {
    add('caseN', 'pendingAmt', 'pendingN');
    if (/冻结|挂到|挂在|扣下来/.test(s)) add('freeze', 'open');
    if (dim === 'E') test('positive', has('freeze') ? 'freeze' : 'pendingAmt');
    if (dim === 'D') {
      prefer(/单数/.test(s) ? 'pendingN' : 'disputed');
      if (/单数/.test(s)) test('positive', 'caseN');
    }
  }
  if (has('dun')) {
    bundle('collection');
    if (/待发|执行|发出|发送/.test(s)) add('todo', 'notified', 'step');
    if (dim === 'E') {
      const k = /没见到|没催/.test(s)
        ? 'duns'
        : /已.*发出/.test(s)
          ? 'notified'
          : /没执行|待发/.test(s)
            ? 'todo'
            : 'dun';
      test(k === 'duns' ? 'zero' : 'positive', k);
      if (k !== 'duns' && !has('disputed')) prefer(k);
    }
  }
  if (
    has('open') &&
    ['E', 'D'].includes(dim) &&
    !has('balance') &&
    !has('main') &&
    !has('disputed') &&
    !has('stages') &&
    !has('netpct') &&
    !has('refund') &&
    !has('netpaid')
  )
    prefer('open');
  if (has('open') && /没结掉|没平|未清金额|还没结清|没结清|未清的/.test(s) && dim !== '-' && !has('main')) {
    test('positive', 'open');
    if (!has('limit') && !has('stages') && !has('dun') && !has('refund')) prefer('open');
  }
  if (has('quota') || has('used') || (has('free') && has('usage'))) {
    bundle('resources');
    if (/赠送资源|扣减|实际扣掉/.test(s)) add('debit');
    if (/减掉免费|扣掉免费|未抵扣/.test(s)) prefer('beyond');
    if (/共享|共用/.test(s)) add('shared', 'rule');
    if (/规则里送|发放量/.test(s)) add('gift', 'plangift', 'giftprice');
    if (/发得少/.test(s)) add('usepct');
    if (dim === 'E' || dim === 'D') {
      if (/没用完|浪费|余下来|还有赠送|剩得最多/.test(s)) test('positive', 'free');
      if (/没用完/.test(s) && has('out')) {
        test('positive', 'out');
        add('lines');
      }
      if (/都用完/.test(s)) {
        test('zero', 'free');
        test('positive', 'usage');
      }
      if (/一兆都没|使用比例最低/.test(s)) test('positive', 'quota');
      if (/浪费|剩得最|余下来/.test(s)) prefer('free');
      if (/用掉的赠送/.test(s)) prefer('used');
    }
  } else if (!has('quota')) del('free');
  if (has('plan') || has('pro') || has('tier')) {
    add('plan', 'base', 'pro', 'lines');
    if (dim !== '-') prefer('plan');
    if (/尊享但/.test(s)) test('positive', 'pro');
    if (/标价|方案|合同/.test(s)) add('monthly', 'rent');
  }
  if (/门槛|阶梯|按天算|按什么单位/.test(s)) add('eligible', 'priceunit', 'level', 'prorate');
  if (/基础语音|老流量包|独立流量包/.test(s)) bundle('offeringRelations');
  if (/返利|约定减|套餐优惠|按量的折扣/.test(s))
    add('tier', 'tariff', 'planoff', 'disc', 'rebate', 'rebatedetail', 'pre', 'discfee');
  if (has('stages')) {
    bundle('milestone');
    if (/交付/.test(s)) add('deliver', 'delLate');
    if (/协议|合同|按验收/.test(s)) add('schedule');
    if (dim !== '-') {
      if (/没按期|有延期|交付延期|延期节点款/.test(s) && !has('latepct')) test('positive', 'late');
      prefer(/延期节点款|关联款/.test(s) ? 'latefee' : /节点款最高|交付延期/.test(s) ? 'stageamt' : 'late');
    }
  }
  if (has('balance') || has('main') || has('bonus')) {
    bundle('balance');
    add('bucket');
    if (/本金/.test(s) && has('open')) {
      add('gap');
      if (dim !== '-') {
        test('negative', 'gap');
        prefer('gap');
      }
    }
    if (has('adjust')) add('mainadj', 'bonusadj');
    if (has('transfer')) add('mtransfer', 'btransfer');
    if (/赠款发放|发放记录/.test(s)) {
      add('moneygift');
      if (dim === 'E') test('positive', 'moneygift');
    }
    if (/余额最高|结余最少/.test(s)) prefer('balance');
  }
  if (has('limit')) {
    bundle('credit');
    if (/变更/.test(s)) {
      add('creditadj');
      if (dim === 'E') test('positive', 'creditadj');
    }
    if (/没临额/.test(s)) {
      test('zero', 'temp');
      prefer('initial');
    }
    if (/按给到|临时提额/.test(s)) prefer('temp');
  }
  if (/限额累计|实扣/.test(s)) add('capused', 'amountded', 'paid', 'write');
  if (spec.scope === 'staff' && /部门|挂在|编制|归属|看得见|调去|调动|签字|算在哪/.test(s))
    add('home', 'groups', 'views', 'bill');
  if (/编制/.test(s)) add('home');
  if (/换了手机|设备登记/.test(s)) add('device');
  if (compareTrees || compareDevices || /换成按户/.test(s)) {
    add('bill', 'people', 'lines');
  }
  if (compareDevices) add('usage');
  if (/调过来|多了人|少了一个人/.test(s)) add('per', 'bill', 'people');
  if (more && /三样/.test(s) && spec.device) add('people', 'usage', 'bill');
  if (more && /逐月/.test(s) && !set.size) add('bill', 'usage');
  if (more && /按用号的人算/.test(s)) add('per');
  if (more && /三样/.test(s) && has('quota')) bundle('resources');
  if (has('disputed') && has('dun') && dim === 'E') sort = 'pendingAmt';
  if (has('discpct') && dim === 'D') add('bill');
  if (has('paid') && has('allocated') && spec.scope === 'staff') add('open');
  if (tokens.includes('refund') && has('open')) add('wait');
  if (has('tax') && dim === 'E') add('bill');
  if (has('saving')) add('bill');
  if (dim === 'E' && has('bill') && tests.some((x) => x[0] === 'ge' && x[1] === 'bill')) add('usage');
  if (has('usage') && dim === 'E' && tests.some((x) => x[1] === 'usage') && has('out')) add('free');
  if (has('quota') && has('usepct') && dim === 'E') add('usage');
  if (spec.tree === 'GROUP' && has('bill') && /有人|人数/.test(s)) add('people');
  // Suppress generic homonyms in specialist domains before planning access.
  if (has('usage') && /一人一号/.test(s) && /流量/.test(s)) sort = 'usage';
  if (has('tax') && !/流量|资源|免费/.test(s)) del('used', 'quota', 'free');
  if (has('planoff') && !/返利/.test(s)) del('rebate', 'rebatedetail');
  if (has('failed') && !/账单|消费|费用/.test(s)) del('bill', 'refund');
  if (has('dun') && has('open') && !/结余|本金/.test(s)) del('balance', 'main', 'bonus', 'bucket');
  if (
    has('quota') &&
    !/实际(?:跑|用|流量|总)|总(?:共用|用量)|用量|没用|一兆|几兆|扣掉|扣减|跑了|跑的|已用流量|用得最少|用了多少|免费抵扣后|用得最快|超过|扣掉的赠送/.test(
      s,
    )
  )
    del('usage', 'usageLines');
  if (has('free') && has('out') && !/支付|缴款/.test(s)) del('paid', 'refund');
  if (has('base') && !/方案|计费记录|实际收/.test(s)) del('rent', 'monthly');
  if (has('dependency') || has('priceunit')) del('usage', 'quota', 'used', 'free', 'usageLines');
  if (has('limit') && !/流量|数据用量/.test(s)) del('usage', 'usageLines');
  if (dim === 'E' && has('free') && has('quota') && /浪费|使用比例最低/.test(s)) add('usage');
  if (
    has('usage') &&
    has('bill') &&
    /员工|同事/.test(s) &&
    /合计|合起来|只看员工|所有员工|全部员工/.test(s) &&
    !limit &&
    !tests.length &&
    !/按人|按员工|分别|名单|都有谁/.test(s)
  )
    dim = '-';
  if (dim === 'E' && spec.device && !limit && !tests.length && !/排名|名单|哪些|各自|按人|按员工/.test(s))
    dim = '-';
  if (
    dim === 'E' &&
    has('usage') &&
    !limit &&
    !tests.length &&
    /合计|全部员工|所有员工/.test(s) &&
    !/(?:按人|按员工|分别|名单)/.test(s)
  )
    dim = '-';
  if (sort && !set.has(sort)) sort = undefined;
  if (!set.size && !tests.length && spec.device)
    return ask('DEVICE_SCOPE', '仅核对企业结算，要看费用、用量还是人数？');
  if (!set.size && !tests.length && periods.length > 1)
    return ask('OUTPUT', '逐月核对费用和用量，还是两个月合计？');
  if (!set.size && !tests.length) return ask('METRIC', '想看企业结算费用、流量、使用人数还是其他项目？');
  for (const [, k] of tests) add(k);
  for (const k of set) if (profile.expand[k]) add(...profile.expand[k]);
  if (has('pct') && opts.dept) return deny('SCOPE', '全司分母超出授权。');
  // Employee grouping never authorizes supplemental billing fields.
  if (dim==='E'&&!limit&&!tests.length&&/加一块|全部加起来|合在一块|汇总成一笔|只要总数|总共用|合在一起|加到一起|只报合计/.test(s)&&!/各自|按人|按员工|分别|每人|谁|名单/.test(s))dim='-';
  if (dim === 'E' && has('out') && periods.length > 1) add('bill');
  if (has('usage') && dim === 'E' && /总用量最多/.test(s)) sort = 'usage';
  if (has('usage') && dim === 'E' && /流量少了|没跑流量|用过|按流量/.test(s) && periods.length === 1)
    sort = 'usage';
  if (dim === 'E' && has('issued')) sort = 'issued';
  if (dim === 'E' && has('deppaid')) sort = 'depapply';
  if (has('pendingAmt') && dim === 'E')
    sort = has('freeze') ? 'freeze' : has('dun') ? 'pendingAmt' : 'disputed';
  if (has('quota') && dim === 'E' && /没用完/.test(s) && has('out')) sort = 'free';
  if (has('used') && /用掉的赠送/.test(s)) sort = 'used';
  if (has('creditadj')) sort = 'temp';
  if (has('moneygift')) sort = 'moneygift';
  if (has('gap') && dim === 'D') sort = 'main';
  if (has('pct') && dim === 'D' && /各占/.test(s)) sort = 'pct';
  if (dim === 'E' && has('quota') && tests.some(([op, k]) => op === 'zero' && k === 'usage')) sort = 'free';
  if (!sort)
    sort =
      /按金额|余额挑|没结掉/.test(s) && has('open')
        ? 'open'
        : /人均/.test(s) && has('per') && !/账单|总费用|省的钱/.test(s)
          ? 'per'
          : /话费榜|话费.{0,2}前|话费最|多花|花钱最|涨得|省的钱|费用最/.test(s) && has('bill')
            ? 'bill'
            : [...set].find((k) => fields[k].unit) || [...set][0];
  const asc = /最少|最低|最划算|从小到大|从低到高|升序|省的钱|往下减|缺口最大/.test(s);
  const cmp =
    ['D', 'E'].includes(dim) &&
    periods.length > 1 &&
    /涨|增长|多花|多用|增加|省的钱|差额|最多|下降|减少|蹿|兆数/.test(s);
  const metrics = [sort, ...[...set].filter((k) => k !== sort)];
  const allKeys = new Set(metrics);
  for (const [k, keys] of Object.entries({
    bill: ['detail', 'fees', 'summary'],
    tax: ['taxfield', 'taxlines', 'taxsum'],
    paid: ['paydetail', 'payevent'],
    refund: ['refundrow', 'fulfilled'],
    open: ['receivable'],
    disc: ['disctotal', 'discfee'],
  }))
    if (set.has(k)) keys.forEach((v) => allKeys.add(v));
  if (set.has('dependency') && [...set].some((k) => ['paid', 'refund', 'usage', 'rent', 'write'].includes(k)))
    return review('RELATION', '套餐约束和交易需分别核查。');
  if (dim === 'D' && spec.tree !== 'ACCOUNT')
    return review('TREE_GROUP', '跨树按部门拆分需要明确重叠成员的分摊规则。');
  if (opts.dept && has('views')) return deny('SCOPE', '部门级授权不返回跨部门组织关系。');
  return {
    spec,
    periods,
    implicit: t.implicit,
    metrics,
    allKeys: [...allKeys],
    dim,
    limit,
    order: [cmp ? (asc ? 'u' : 'd') : asc ? 'asc' : 'desc', sort],
    asc,
    cmp,
    tests,
    budget,
    rate,
  };
}
