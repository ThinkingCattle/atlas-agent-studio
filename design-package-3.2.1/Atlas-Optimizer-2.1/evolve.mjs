import { suggest, candidate } from "./evolution/terms.mjs";
import {
  migrate,
  learn,
  lint,
  variants,
  load,
  rows,
  put,
} from "./evolution/transfer.mjs";
import { validate } from "./core/portable/adapter.mjs";
import { methods } from "./core/portable/catalog.mjs";
const [cmd, a, b, c, d] = process.argv.slice(2);
switch (cmd) {
  case "terms":
    put(c, suggest(rows(a), load(b)));
    break;
  case "candidate":
    put(d, candidate(rows(a), load(b), load(c)));
    break;
  case "migrate": {
    const res = migrate(load(a), load(b), c === "-" ? {} : load(c));
    put(d, res);
    console.log(res.decision, res.matched, res.edges, res.issues.length);
    if (res.issues.length) process.exitCode = 2;
    break;
  }
  case "learn": {
    const r = learn(rows(a), rows(b), load(c), d);
    console.log({
      inserted: r.inserted,
      skipped: r.skipped,
      methods: r.methods,
    });
    break;
  }
  case "lint":
    put(b, lint(rows(a)));
    break;
  case "generate":
    put(
      b,
      variants(load(a))
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
    break;
  case "inspect": {
    const r = validate(load(a));
    console.log(
      r.cards.map((c) => ({
        method: methods[c.method],
        verdict: c.verdict,
        fixes: c.fixes,
        losses: c.losses,
      })),
    );
    break;
  }
  default:
    console.log(
      "node evolve.mjs migrate OLD NEW METRICS OUT | lint CASES OUT | generate SEEDS OUT | learn BEFORE AFTER MANIFEST DIR | inspect PACK",
    );
}
