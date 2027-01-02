import { cards, context } from '../runtime/cards.mjs';
import { model, vectors } from '../runtime/vector.mjs';
import fs from 'node:fs';
let docs = [];
for (let i = 0; i < cards.length; i += 6)
  docs.push(
    ...(await vectors(
      cards.slice(i, i + 6).map((c) => c.text),
      30000,
    )),
  );
fs.writeFileSync(new URL('../runtime/index.json', import.meta.url), JSON.stringify({ model, context, docs }));
console.log(docs.length, docs[0].length);
