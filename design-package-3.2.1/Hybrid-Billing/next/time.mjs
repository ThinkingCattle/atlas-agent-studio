import { identity } from '../src/org.mjs';
import { ask, review } from './scope.mjs';
export const current = identity.months.at(-1);
function shift(p, i) {
  let [y, m] = p.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + i)).toISOString().slice(0, 7);
}
const cn = '零一二三四五六七八九';
export function number(x) {
  if (!x) return 0;
  x = x.replaceAll('两', '二').replace('俩', '二').replace('仨', '三');
  if (/^[0-9.]+$/.test(x)) return Number(x);
  let sum = 0,
    v = 0,
    last = 1;
  for (const c of x) {
    if (cn.includes(c)) v = cn.indexOf(c);
    else {
      last = { 十: 10, 百: 100, 千: 1000, 万: 10000 }[c];
      sum += (v || 1) * last;
      v = 0;
    }
  }
  return sum + (x.length > 2 && x.at(-2) !== '零' && last > 10 ? (v * last) / 10 : v);
}
export function time(s) {
  if (
    /同一天|同日|同期|截至上月.{0,3}号|上月到今天|去年同|日均|[一二三四五六七八九十廿零]{1,4}(?:号|日)(?:之?[前后]|以[前后]|当天|为止|截止|的账|的用量)|昨天|昨日|上周|每天|逐日|上个?季度|上半年|按周|[0-9]+[日号]|上半月|工作日|前[0-9一二三四五六七八九十]+天|[0-9一二三四五六七八九十]+天内|月初到|月中到/.test(
      s,
    )
  )
    return review('ASOF', '当前只有月快照，缺少同日或更细粒度数据，不能用整月替代。');
  if (/最近[一二三四五六七八九十0-9]+个?月|近[一二三四五六七八九十0-9]+个?月|去年全年|全年|今年累计/.test(s))
    return review('WINDOW', '请确认连续账期与月中截止点，当前快照无法保证完整覆盖。');
  const found = [];
  const fallbackPrevious = /再往前|再上个|往前推/.test(s);
  const years = current.slice(0, 4);
  for (const m of s
    .replace(/九十十一这三个月/g, '九月十月十一月')
    .matchAll(
      /20\d\d-\d\d|(?:(?:20\d\d年|去年|今年))?(?:\d{1,2}|十[一二]?|[一二三四五六七八九])月份?|上上个?月|上个?月|上个?账期|上期|前一个月|本期|本月|这个?月|当期|这期|这个?账期|年初|去年年底|上一整月|现在|今天|这两个月|前月|上个?月度/g,
    )) {
    const z = m[0],
      n = z.match(/^((?:20\d\d年|去年|今年))?(\d{1,2}|十[一二]?|[一二三四五六七八九])月/);
    if (n)
      found.push(
        (n[1] === '去年' ? +years - 1 : n[1]?.startsWith('20') ? n[1].slice(0, 4) : years) +
          '-' +
          String(number(n[2])).padStart(2, '0'),
      );
    else if (z.includes('-')) found.push(z);
    else if (z === '年初') found.push(years + '-01');
    else if (z === '去年年底') found.push(+years - 1 + '-12');
    else if (/上上|前月/.test(z)) found.push(shift(current, -2));
    else if (/^上|^前/.test(z)) found.push(shift(current, -1));
    else if (z === '这两个月') found.push(current, shift(current, -1));
    else if (!found.length || !['现在', '今天'].includes(z)) found.push(current);
  }
  const relative =
    /环比|较上|相比|比上|跟上|变多|变少|变了|没变|涨|变贵|(?:为什么|为啥|怎么).{0,6}(?:贵|变高|多扣)|贵了|多出来|增加|比.*多用|增长|上升|下降|多收|多扣|多花|省的钱|涨得|跟着降|调动前后|(?<!多)少了|省了钱|多了|差额|用得更多还|更贵|多打了折/.test(
      s,
    );
  const p = [...new Set(found)];
  if (p.length === 1 && fallbackPrevious) p.push(shift(p[0], -1));
  if (!p.length && /哪[些个].*(长得|增幅|增长)/.test(s))
    return ask('COMPARE', '请说明对比月份，想看增长量还是增长比例？');
  if (!p.length && /怎么跟|不一样|对不上/.test(s))
    return ask('TIME', '要核对哪个月，按财务、协作群还是管理视图？');
  if (!p.length)
    p.push(/现在|最新|这月|出来了|这期|调动|调过来|登记|目前|今天/.test(s) ? current : shift(current, -1));
  if (!found.length && /调过来|调动前后|少了.{0,2}个人/.test(s)) p[0] = current;
  if (p.length === 1 && relative && !/没付上|明细有没有少|几张作废/.test(s)) p.push(shift(p[0], -1));
  if (p.length === 1 && /少了.{0,2}个人|调过来|调动前后|变化多少|换部门/.test(s)) {
    p[0] = current;
    p.push(shift(current, -1));
  }
  if (p.length > 3 || !p.every((x) => identity.months.includes(x)))
    return review('PERIOD', '所需账期缺少完整快照，请补齐后核对。');
  return { periods: p.sort().reverse(), implicit: found.length === 0 };
}
