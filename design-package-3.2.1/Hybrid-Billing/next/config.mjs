import { identity, units } from '../src/org.mjs';
import { regions, tenant } from './statement.mjs';
export const small = process.env.ATLAS_FIXTURE === 'S01';
export const target = 'AtlasNext/EnterpriseCare';
const root = process.env.ATLAS_DEPT || undefined;
export const dept = small ? root : units.find((u) => u.id === root || u.name === root)?.id;
if (root && (!dept || (small && !regions.includes(dept)))) throw Error('Unknown authorized department');
export const custId = small ? tenant : identity.tenant;
