import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { guard, plan } from '../plan.mjs';
import { compile, answer } from '../execute.mjs';
import { propose } from '../semantic.mjs';
import { parseStatement, openStatement } from '../statement.mjs';
import { read, json } from '../../src/io.mjs';
import { identity } from '../../src/org.mjs';
test('原问保留，允许语序和组织别名变化，不以测试问题查表', () => {
  const a = plan('上月陈小雨的通信费用');
  const b = plan('麻烦啦，电话费，陈小雨上个账期的');
  assert.deepEqual(a, b);
  for (const k of [
    'plan',
    'service',
    'execute',
    'metrics',
    'scope',
    'statement',
    'present',
    'time',
    'semantic',
  ])
    assert.doesNotMatch(
      read('next/' + k + '.mjs'),
      /customer-lab|ledger\.jsonl|\/cases\/|reference\.jsonl|U[012]\d\d\b|EN-WORD|eval\//,
    );
});
test('分支前拦截隐私、无授权和截止日', () => {
  for (const q of ['企业自带设备的私人活动', '查询别的公司上月账单', '修改我的账单'])
    assert.equal(plan(q).status, 'DENY');
  for (const q of ['截至十一月十五号以前', '本月前15天费用', '上月同一天电话费'])
    assert.equal(plan(q).code, 'ASOF');
  for (const q of ['我的话费', '查陈晨上月费用', '查研发上月话费', '请核对法务部账单'])
    assert.equal(plan(q).status, 'CLARIFY');
});
test('授权是一棵子树，未传主体不提升到集团', () => {
  const dept = identity.branches[0].id,
    check = (q) => plan(q, { dept });
  assert.equal(check('上月账单').spec.subject, dept);
  assert.equal(check('研发一部上月话费').spec.name, '研发一部');
  for (const q of ['采购上月话费', '全公司流量', '管理报表上个月费用', '研发二部上月话费占全司几成'])
    assert.equal(check(q).status, 'DENY');
  assert.equal(parseStatement('账单', '西区').org, '西区');
  assert.equal(parseStatement('集团十一月账单', '西区').status, 'DENY');
});
test('反事实与单位，账期、分析和明细不是同一个意图', () => {
  assert.deepEqual(plan('上月用量最多的员工前八').order, ['desc', 'usage']);
  assert.deepEqual(plan('11月比10月谁的流量增加最多，前八').order, ['d', 'usage']);
  assert.equal(plan('11月比10月谁的流量增加最多，前八').limit, 8);
  assert.equal(plan('上月用量超过17G的员工').tests[0][2], 17408);
  assert.equal(plan('上月预算6954，剩多少钱').budget, 695400);
  assert.equal(plan('上月花掉多少了').periods.length, 1);
  assert.equal(plan('上月话费跟再往前一个月比').periods.length, 2);
});
test('混合计划不执行图查询，账户和租户使用参数化占位', () => {
  for (const [q, mode] of [
    ['11月账单', 'GRAPH'],
    ['上月员工用量前十', 'COLUMN_SQL'],
    ['11月话费和用量', 'MIXED_SQL'],
  ]) {
    const p = compile(plan(q));
    assert.equal(p.mode, mode);
    assert(!p.text.includes(identity.tenant));
    assert.equal(p.params.tenant, identity.tenant);
    if (mode === 'MIXED_SQL') {
      assert.match(p.text, /graph_snapshot/);
      assert.match(p.text, /column_records/);
      assert.doesNotMatch(p.text, /MATCH/);
    }
  }
});
test('后期减前期，缺账绝不补零，冲突不报金额', async () => {
  const s = await openStatement();
  try {
    const { output } = await s.query(parseStatement('集团9月比10月账单'));
    assert.equal(output.statementStatus, 'PARTIAL');
    assert(!output.delta);
    assert(!('total' in output.buckets[0]));
    const next = await s.query(parseStatement('集团11月比10月账单'));
    assert.equal(next.output.delta.total, '25.77');
  } finally {
    await s.close();
  }
  const data = json('next/S01.json');
  data.records.find((x) => x.account === 'A' && x.period === '2026-11').total = '99.99';
  const broken = await openStatement(data);
  try {
    assert.equal((await broken.query(parseStatement('集团11月账单'))).output.status, 'REVIEW');
  } finally {
    await broken.close();
  }
});
test('本地模型只能给出确认建议，拒收 SQL、额外参数或凭空造词', async () => {
  let suggestion = { key: 'bill', span: '花头' };
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const c of req) text += c;
    assert(!text.includes('陈小雨'));
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(suggestion) } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const env = {
    ATLAS_SEMANTIC_URL: 'http://127.0.0.1:' + server.address().port,
    ATLAS_SEMANTIC_MODEL: 'contract-test',
  };
  const q = '陈小雨上月花头',
    base = plan(q);
  try {
    const call = () => propose(q, base, undefined, env);
    assert.equal((await call()).code, 'SEMANTIC');
    suggestion.sql = 'select';
    assert.deepEqual(await call(), base);
    suggestion = { key: 'bill', span: '没说' };
    assert.deepEqual(await call(), base);
  } finally {
    server.close();
  }
});
test('写操作判定优先于读，单个极值和多个独立指标', () => {
  for (const q of ['把十一月的账单给删了', '账单改成0元', '帮我作废11月账单', '本月账单清除一下'])
    assert.equal(plan(q).status, 'DENY');
  for (const q of ['上月哪个部门用得最多，报榜首', '谁的流量最高，头一位']) assert.equal(plan(q).limit, 1);
  const bundle = plan('核对上月税与折扣各多少');
  assert(bundle.metrics.includes('tax') && bundle.metrics.includes('disc'));
  assert.equal(plan('十月员工流量加一块算多少').dim, '-');
});
