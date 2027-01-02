import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const home = fileURLToPath(new URL('../', import.meta.url));
export const file = (p) => path.resolve(home, p);
export const read = (p) => fs.readFileSync(file(p), 'utf8');
export const json = (p) => JSON.parse(read(p));
export const rows = (p) =>
  read(p)
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l));
export function save(p, d) {
  fs.mkdirSync(path.dirname(file(p)), { recursive: true });
  fs.writeFileSync(file(p), typeof d === 'string' ? d : JSON.stringify(d, null, 2) + '\n');
}
export const lines = (name, d) => save(name, d.map((r) => JSON.stringify(r)).join('\n') + '\n');
export const studio =
  process.env.STUDIO_HOME ||
  [file('../Atlas-Studio-2.3'), file('../../atlas-agent-studio')].find((p) =>
    fs.existsSync(path.join(p, 'src/archive.js')),
  );
export const target = 'EnterpriseAtlas/BillingAdvisor';
