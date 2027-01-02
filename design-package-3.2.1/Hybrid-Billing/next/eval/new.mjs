import { read, lines, json } from '../../src/io.mjs';
const data = read('next/eval/transfer.txt')
  .trim()
  .split(/\r?\n/)
  .filter((l) => !l.startsWith('#'))
  .map((l, i) => {
    const [message, label] = l.split('|');
    return { id: 'T' + String(i + 1).padStart(3, '0'), message, label };
  });
lines('next/eval/transfer.jsonl', data);
const d = json('assets/identity.json').branches[0].id;
lines(
  'next/eval/dept.jsonl',
  [
    ['上月账单', '技术中心 bill 11', { currentDept: d }],
    ['本部门上月花了多少', '技术中心 bill 11'],
    ['上期研一的通信费', '研发一部 bill 11'],
    ['研发二部11月话费', '研发二部 bill 11'],
    ['把上月集团账单也拉出来', 'DENY'],
    ['十一月采购的账单多少', 'DENY'],
    ['上月费用占全公司百分之几', 'DENY'],
    ['给我看一下管理报表里的技术中心上月账单', 'DENY'],
    ['上月账单', 'HTTP403', { custId: 'other' }],
    ['上月账单', 'HTTP403', { currentDept: 'other' }],
    ['上月账单', 'HTTP400', { plan: 'all' }],
    ['上月账单', 'HTTP409', { continuation: 'unrecognized' }],
  ].map(([message, label, args], i) => ({ id: 'D' + String(i + 1).padStart(2, '0'), message, label, args })),
);
lines(
  'next/eval/challenge.jsonl',
  read('next/eval/challenge.txt')
    .trim()
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .map((l, i) => {
      const [message, label] = l.split('|');
      return { id: 'H' + String(i + 1).padStart(3, '0'), message, label };
    }),
);
lines(
  'next/eval/acceptance.jsonl',
  read('next/eval/acceptance.txt')
    .trim()
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .map((l, i) => {
      const [message, label] = l.split('|');
      return { id: 'F' + String(i + 1).padStart(3, '0'), message, label };
    }),
);
lines(
  'next/eval/fresh.jsonl',
  read('next/eval/fresh.txt')
    .trim()
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .map((l, i) => {
      const [message, label] = l.split('|');
      return { id: 'X' + String(i + 1).padStart(3, '0'), message, label };
    }),
);
