// This runner deliberately accepts only a numbered synthetic fixture or a list of such fixtures.
import fs from 'node:fs';
import { openStores } from '../../Hybrid-Billing/src/stores.mjs';
import { context } from '../runtime/cards.mjs';
import { createHost } from '../runtime/host.mjs';
import { openRecall } from '../runtime/retrieve.mjs';
import { runApproved } from '../runtime/agent.mjs';
const data = JSON.parse(fs.readFileSync('offline/inputs.json'));
const segments = process.argv.slice(2).map((id) => data.find((x) => String(x.id) === id)?.question);
if (!segments.length || segments.length > 3 || segments.some((x) => !x))
  throw Error('Use one to three sample numbers from 1 through 12');
const pool = await openRecall();
let store;
try {
  store = await openStores();
  const result = await runApproved(
    { question: segments.join('; '), segments, principal: { custId: context.tenant, role: 'finance' } },
    pool,
    createHost(store, { allowFixtureObservations: true }),
  );
  console.log(JSON.stringify(result.output));
  if (process.env.ATLAS_TRACE === '1') console.error(JSON.stringify(result.trace, null, 2));
} finally {
  await pool.close();
  await store?.close();
}
