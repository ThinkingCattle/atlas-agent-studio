// The directory is a versioned projection. Only the trusted host selects custId.
// No prompts, user-supplied predicates or case data enter this module.
import { json } from '../src/io.mjs';
export const identity = json('en/identity.json');
export const units = [...identity.units, ...identity.branches];
export const trees = { ACCOUNT: 'Account', GROUP: 'Group', OPV: 'Management view' };
export function authorize(custId, principal) {
  if (
    typeof custId !== 'string' ||
    !custId ||
    principal?.custId !== custId ||
    principal.role !== 'finance' ||
    custId !== identity.tenant
  )
    throw Error('SCOPE');
  return custId;
}
export function indexDirectory(data, custId) {
  const customers = data.customers.filter((r) => r.custId === custId);
  if (customers.length !== 1) throw Error('CUSTOMER');
  const byScope = new Map();
  for (const tree of Object.keys(trees))
    for (const month of identity.months) {
      const records = data.nodes.filter(
        (u) =>
          u.period === month &&
          u.tree === tree &&
          (tree === 'OPV' ? u.managementCustomerId === custId : u.customerId === customers[0].custId),
      );
      const map = new Map(records.map((r) => [r.key, r]));
      const root = records.filter((n) => n.parent === null);
      if (
        root.length !== 1 ||
        root[0].unitId !== custId ||
        records.length !== map.size ||
        new Set(records.map((r) => r.unitId)).size !== records.length
      )
        throw Error('INVALID_ROOT');
      const ancestry = new Map();
      for (const r of records) {
        const path = new Set();
        let node = r;
        for (;;) {
          if (!node || path.has(node.unitId)) throw Error('CYCLE_OR_ORPHAN');
          path.add(node.unitId);
          if (node.parent === null) break;
          node = map.get(node.parent);
        }
        ancestry.set(r.key, path);
      }
      const lines = new Map();
      for (const member of data.members.filter(
        (m) => m.period === month && m.tree === tree && m.customerId === custId,
      )) {
        if (
          !map.has(member.key) ||
          !['COPE', 'BYOD'].includes(member.device) ||
          !member.acct ||
          !member.subscriber
        )
          throw Error('BAD_MEMBERSHIP');
        const item = lines.get(member.acct) ?? {
          staff: member.staff,
          device: member.device,
          subscriber: member.subscriber,
          units: new Set(),
        };
        // The fixture is one enterprise line per settlement account. Do not apportion shared accounts silently.
        if (
          item.staff !== member.staff ||
          item.device !== member.device ||
          item.subscriber !== member.subscriber
        )
          throw Error('ALLOCATION_REQUIRED');
        for (const unit of ancestry.get(member.key)) item.units.add(unit);
        lines.set(member.acct, item);
      }
      if (!lines.size) throw Error('EMPTY_DIRECTORY');
      byScope.set(tree + '/' + month, lines);
    }
  return byScope;
}
const index = indexDirectory(json('data/directory.json'), identity.tenant);
export function bindScope(plan, directory = index) {
  const tree = plan.tree ?? identity.defaultTree;
  if (!Object.hasOwn(trees, tree) || (plan.device !== undefined && !['COPE', 'BYOD'].includes(plan.device)))
    throw Error('Scope denied');
  return plan.periods.map((month) => {
    const rows = directory.get(tree + '/' + month);
    if (!rows) throw Error('Missing snapshot');
    const allowed = [],
      selected = new Set();
    for (const [acct, row] of rows) {
      if (plan.device && row.device !== plan.device) continue;
      const yes =
        plan.scope === 'tenant' ||
        (plan.scope === 'dept' ? row.units.has(plan.subject) : row.staff === plan.subject);
      if (yes) selected.add(acct);
      if (yes || plan.metric === 'share') allowed.push(acct);
    }
    return { month, allowed, selected };
  });
}
