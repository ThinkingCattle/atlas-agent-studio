import { fields, publicIds, closure } from '../../Hybrid-Billing/en/metrics.mjs';
import { identity } from '../../Hybrid-Billing/en/org.mjs';
import { json } from '../../Hybrid-Billing/src/io.mjs';
import { resolveBindings } from '../../Hybrid-Billing/en/binding.mjs';
import { createHash } from 'node:crypto';
export const sha = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const ontology = json('assets/ontology.json');
const { physical } = resolveBindings(json('en/binding.json'), ontology);
export const tenant = identity.tenant,
  schema = ontology.snapshot;
const desc = {
  bill: 'Gross invoice total, total charged expense and overall expenditure including tax after discounts',
  base: 'Recurring fixed subscription and line rental',
  out: 'Excess fees charged beyond a plan or bundle, additional spending over the included limits',
  tax: 'Tax amount on invoices, VAT and government levies',
  paid: 'Gross amount successfully received from the payer, before refunds',
  pays: 'Number of successful payments',
  failed: 'Count of unsuccessful payment attempts',
  refund: 'Cash credited back to payer, completed reimbursement',
  wait: 'Unsettled pending refund being processed',
  open: 'Unpaid amount still owed to settle outstanding invoices',
  netpaid: 'Net amount retained from payments after deducting completed refunds',
  usage: 'Total mobile data consumption, bandwidth and network traffic',
  quota: 'Original total volume of included mobile data entitlement',
  free: 'Unused portion of included data allowance still available',
  used: 'Volume consumed from the included data allowance',
  avg: 'Mean gross bill allocated per distinct billing account',
  per: 'Mean gross bill per employee',
  mbper: 'Average data volume per employee',
  gbcost: 'Total expense divided by data volume in GB',
  net: 'Expense before tax',
  taxpct: 'Fraction of invoice paid in tax',
  outpct: 'Fraction of gross expense due to overages',
  balance: 'Combined wallet funds available',
  main: 'Cash principal only',
  bonus: 'Promotional funds only',
};
export function pathTo(target, relations = ontology.relations) {
  const root = physical('Customer');
  const queue = [{ at: root, edges: [] }],
    seen = new Set([root]);
  while (queue.length) {
    const { at, edges } = queue.shift();
    if (at === target) return edges;
    if (edges.length >= 6) continue;
    for (const r of relations)
      if (r.source === at && r.businessEdges > 0 && r.type && r.cardinality && !seen.has(r.target)) {
        seen.add(r.target);
        queue.push({
          at: r.target,
          edges: [...edges, { from: r.source, edge: r.type, to: r.target, cardinality: r.cardinality }],
        });
      }
  }
  return null;
}
export const contracts = Object.fromEntries(
  closure(publicIds).map((id) => {
    const f = fields[id],
      types = f.kinds.map(physical);
    return [
      id,
      {
        types,
        unit: f.unit,
        grain: f.grain,
        op: f.operation,
        field:
          f.operation === 'u'
            ? 'units'
            : f.operation === 'n'
              ? 'id'
              : f.operation === 't'
                ? 'tax'
                : f.operation === 'g'
                  ? 'amount tax'
                  : f.source
                    ? 'amount'
                    : null,
        state: f.state,
        category: f.category,
        paths: types.map((k) => pathTo(k)),
      },
    ];
  }),
);
export const cards = publicIds
  .slice()
  .sort()
  .map((id) => {
    const f = fields[id];
    const terms = [
      ...new Set(
        [f.label, ...f.aliases]
          .map((s) => s.toLowerCase())
          .filter(
            (s) => s.split(' ').length <= 4 && !/\b(we|i|my|our|did|show|what|give|how|november)\b/i.test(s),
          ),
      ),
    ];
    const meaning = desc[id] || f.label;
    const src = contracts[id];
    const graph = src.types
      .flatMap((t) => [t, ontology.entities.find((e) => e.name === t).domain])
      .concat(
        src.paths.flatMap((p) => p?.map((e) => e.edge) || []),
        [src.state, src.category, src.field],
      )
      .filter(Boolean)
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replaceAll('_', ' ');
    return {
      id,
      label: f.label,
      terms,
      meaning,
      unit: f.unit,
      text: meaning + '. ' + terms.slice(0, 5).join(', ') + '. Unit ' + f.unit,
      graph,
    };
  });
export const context = { tenant, schema, role: 'finance', version: sha([cards, contracts]) };
export const ids = cards.map((c) => c.id);
export const allowed = (ctx) =>
  ctx.tenant === tenant && ctx.schema === schema && ctx.role === 'finance' && ctx.version === context.version;
