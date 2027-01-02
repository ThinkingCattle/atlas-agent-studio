import { fields, publicIds } from './metrics.mjs';
import { identity as id, units, bindScope } from './org.mjs';
export const identifier = (x) =>
  id.employees.filter((e) => e.name === x.name).length > 1 ? x.name + ' (' + x.staffNo + ')' : x.name;
export const scopeSet = (c, p, tree = c.spec.tree) =>
  bindScope({ ...c.spec, tree, periods: [p] })[0].selected;
export const treeTitle = { ACCOUNT: 'Account', GROUP: 'Group', OPV: 'Management view' };
export const deviceTitle = { COPE: 'COPE', BYOD: 'BYOD' };
export const stop = (code, message, status = 'CLARIFY') => ({ status, code, message });
export const normalize = (q) =>
  q
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9&']+/g, ' ')
    .trim();
export const contains = (q, s) => (' ' + q + ' ').includes(' ' + normalize(s) + ' ');
// Only directory entries may anchor a person or a team. An unresolved subject must never widen a request.
const allowed = new Set(
  'here date the by for our my us this last each an a all every company employees employee staff people person departments department teams team users user account accounts cope byod group opv flight dispute collections growth increase change decline drop total amount value name names how current previous this november december october september january dec oct jan nov sep during money did have spending online use data came sent returned bank month months what was out funds which top bottom now corporate per funds during refund balance upper original cash mobile online our gb sorted bandwidth a same across between colleague summary department traffic nov more line less who any employee usage payments in late direct successful net highest lowest level across fees some collection and after that there it payable interest cash bandwidth levies receipts charges outlay bundle most increase cost company issued numbers with phone on taxman'.split(
    ' ',
  ),
);
for (const k of publicIds)
  for (const alias of fields[k].aliases) for (const t of normalize(alias).split(' ')) allowed.add(t);
for (const word of 'are separate distinguish contrast summarize report give provide compare show find list tied sent settled its way outlay extras incurs subscription size principal capacity remitted reimbursement reimbursements remittance difference billable addition returned chargeback reimbursement payable show actually still there be been you can i we they is did do does was has had have were am pull list get got look show spent display find break tell me check send please give what who total last month so far which previous period compare week how much many also exactly received got reported give need want only just when where why explain see split bottom both level highest lowest any present provide use pay cost mobile internet service on lines due account more less per largest smallest fees fees incurred available came take one two three four five six seven eight nine ten corporate personal closed rank include each now what that there s m to a would could will should no thank thanks let sort return list split change compare between before without open provisional since against with customer year today mtd remaining up new subject company fiscal team billing aggregate combined settlement card total count failed next charges reimbursement pro cny downloads department total during us traffic month quarter period thing another prior debt amount available current record report answer names value last direct who went signed colleague working commercial business accounting voice difference team issue made month all used surge monthly back data browsing received money growth spent than date for our side sent allowance gigabyte only generate single mobile actual single what’s tell yesterday go again compute estimate numbers balance give last show jan january february march april may june july august september october november december'.split(
  ' ',
))
  allowed.add(word);
export function resolveScope(q, periods, dept, original) {
  const people = id.employees.filter((e) => contains(q, e.staffNo) || contains(q, e.name));
  const numbered = people.filter((e) => contains(q, e.staffNo));
  const staff = numbered.length === 1 && people.every((e) => e.name === numbered[0].name) ? numbered : people;
  const teams = units.filter((u) => u.labels.some((l) => contains(q, l)));
  if (staff.length > 1) return stop('PERSON', 'Which employee do you mean? Please give one staff number.');
  if (teams.length > 1 || (!teams.length && /\b(engineering|east|r&d)\b/.test(q)))
    return stop('TEAM', 'Which department do you mean?');
  if (/\b(my team|our team|my department|our department)\b/.test(q) && !dept && !teams.length)
    return stop('TEAM', 'Which department do you mean?');
  let clean = ' ' + q + ' ';
  for (const e of [...teams, ...people])
    for (const name of [e.staffNo, ...e.labels].filter(Boolean))
      clean = clean.replaceAll(' ' + normalize(name) + ' ', ' here ');
  const unknownOriginal =
    original
      .replace(/[’']/g, "'")
      .replace(/'s\b/gi, '')
      .match(/\b[A-Z][a-z]+\b/g) || [];
  if (
    unknownOriginal.some(
      (w, i) =>
        (i > 0 || !original.startsWith(w) || /^[A-Z][a-z]+ [A-Z][a-z]+/.test(original)) &&
        !allowed.has(w.toLowerCase()) &&
        clean.split(' ').includes(w.toLowerCase()),
    ) ||
    (/\b(?:does|did|has|is|for employee|about|employee named)\s+([a-z]+)\b/.test(clean) &&
      [...clean.matchAll(/\b(?:does|did|has|is|for employee|about|employee named)\s+([a-z]+)\b/g)].some(
        (m) => !allowed.has(m[1]),
      )) ||
    (/^[a-z]+ [a-z]+ (?:bill|cost|usage|spend|tax|refunds)\b/.test(clean.trim()) &&
      clean
        .trim()
        .split(' ')
        .slice(0, 2)
        .every((s) => !allowed.has(s)))
  )
    return stop('SCOPE', 'Please specify a department or a staff number in your company directory.');
  if (/\b(?:the|our|my) (?:[a-z]+) (?:team|branch|department|group)\b/.test(clean.replaceAll('here', '')))
    return stop('SCOPE', 'Please specify a department or a staff number in your company directory.');
  if (
    /\b(e\d+|someone|someone else|his|her|my own|my personal|employee named|staff member|my line|that employee|that department|employee id)\b/.test(
      clean,
    ) ||
    /\b(?:for|of|in|by|from|to) (?:the )?(?:[a-z]+ )?(?:llc|inc|corporation|ltd)\b/.test(clean) ||
    [...clean.matchAll(/\b(?:for|of|in|from|on|at|by|to)\s+([a-z']+)\b/g)].some((m) => !allowed.has(m[1])) ||
    [...original.toLowerCase().matchAll(/\b([a-z]+)[’']s\b/g)].some(
      (m) =>
        !allowed.has(m[1]) &&
        !['it', 'what', 'how', 'that', 'who', 'where', 'let', 'there'].includes(m[1]) &&
        clean.split(' ').includes(m[1]),
    ) ||
    /\b(?:here )?(?:named|employee number|employee code|employee no|id|staff no|phone ending)\b/.test(
      clean,
    ) ||
    /\b[a-z]+ (?:team|division|branch|department)\b/.test(
      clean.replace(
        /\b(each|every|by|per|which|what|our|my|top|the|one|a|here) (team|division|branch|department)\b/g,
        '',
      ),
    )
  )
    return stop('SCOPE', 'Please specify a department or a staff number in your company directory.');
  const employee = staff[0],
    team = teams[0];
  const tree = /\bopv\b|management view/.test(q)
    ? 'OPV'
    : /group tree|subscriber group/.test(q)
      ? 'GROUP'
      : 'ACCOUNT';
  const own = /\bbyod\b|personal devices|employee owned/.test(q),
    issued = /\bcope\b|company issued|corporate devices/.test(q);
  if (own && issued) return stop('DEVICE', 'Which device group do you want, COPE or BYOD?');
  const device = own ? 'BYOD' : issued ? 'COPE' : undefined;
  const s = employee || team || units.find((u) => u.id === dept);
  const spec = {
    scope: employee ? 'staff' : s ? 'dept' : 'tenant',
    subject: s?.id || id.tenant,
    name: employee ? identifier(employee) : s?.name || id.org,
    tree,
    device,
  };
  for (const p of periods) {
    const subset = scopeSet({ spec }, p);
    if (dept) {
      const grant = scopeSet({ spec: { scope: 'dept', subject: dept, tree: 'ACCOUNT' } }, p);
      if ([...subset].some((a) => !grant.has(a)))
        return stop('ACCESS', 'This request is outside your authorized scope.', 'DENY');
    }
    if (employee && team) {
      const group = scopeSet({ spec: { scope: 'dept', subject: team.id, tree } }, p);
      if ([...subset].some((a) => !group.has(a)))
        return stop(
          'MEMBER',
          'The employee and department do not match for that period. Please confirm the scope.',
        );
    }
    if (!subset.size) return stop('EMPTY', 'No matching lines were found. Please confirm the scope.');
  }
  return { spec, clean };
}
