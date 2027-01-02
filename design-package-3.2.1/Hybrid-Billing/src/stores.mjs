import { DuckDBInstance } from '@duckdb/node-api';
import graph from '@ladybugdb/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { json, rows } from './io.mjs';
const cols = 'id kind tenant period dept staff acct category state amount tax units'.split(' ');
const numeric = ['amount', 'tax', 'units'];
const lit = (s) => "'" + s.replaceAll('\\', '/').replaceAll("'", "''") + "'";
export const ontology = json('assets/ontology.json');
export const catalog = Object.fromEntries(ontology.entities.map((e) => [e.name, e]));
const plain = (o) => JSON.parse(JSON.stringify(o, (_, x) => (typeof x === 'bigint' ? Number(x) : x)));
export async function openStores() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-dual-'));
  const db = new graph.Database(':memory:', 640 * 1024 * 1024),
    g = new graph.Connection(db, 2);
  const d = await DuckDBInstance.create(':memory:', { threads: '2', memory_limit: '320MB' }),
    sql = await d.connect();
  const plans = new Map();
  async function cypher(statement, params) {
    let r;
    if (params) {
      if (!plans.has(statement)) plans.set(statement, await g.prepare(statement));
      const stmt = plans.get(statement);
      if (!stmt.isSuccess()) throw Error(stmt.getErrorMessage());
      r = await g.execute(stmt, params);
    } else r = await g.query(statement);
    try {
      return plain(await r.getAll());
    } finally {
      r.close();
    }
  }
  const query = async (s, params) => plain((await sql.runAndReadAll(s, params)).getRowObjects());
  const close = async () => {
    await g.close();
    await db.close();
    sql.closeSync();
    d.closeSync();
  };
  try {
    const facts = rows('data/facts.jsonl'),
      edges = rows('data/edges.jsonl');
    const csv = (name, items, keys) => {
      const f = path.join(tmp, name + '.csv');
      const data = items
        .map((row) =>
          keys
            .map((k) => {
              const v = String(row[k]);
              if (!/^[a-zA-Z0-9_\-/]+$/.test(v)) throw Error('invalid field ' + k);
              return v;
            })
            .join(','),
        )
        .join('\n');
      fs.writeFileSync(f, data + '\n');
      return lit(f);
    };
    const csvGraph = csv(
      'graph',
      facts.filter((r) => catalog[r.kind].storage === 'graph'),
      cols,
    );
    const csvColumn = csv(
      'column',
      facts.filter((r) => catalog[r.kind].storage === 'column'),
      cols,
    );
    const csvLinks = csv(
      'edges',
      edges.filter((r) => r.engine === 'CYPHER'),
      ['src', 'dst', 'kind', 'tenant'],
    );
    const csvAll = csv('refs', edges, ['src', 'dst', 'kind', 'tenant', 'engine']);
    await cypher(
      'CREATE NODE TABLE V(' +
        cols.map((k) => k + ' ' + (numeric.includes(k) ? 'INT64' : 'STRING')).join(',') +
        ', PRIMARY KEY(id))',
    );
    await cypher('CREATE REL TABLE R(FROM V TO V, kind STRING, tenant STRING)');
    await cypher('COPY V FROM ' + csvGraph + ' (HEADER=false)');
    await cypher('COPY R FROM ' + csvLinks + ' (HEADER=false)');
    const fields = cols.map((k) => k + ' ' + (numeric.includes(k) ? 'BIGINT' : 'VARCHAR')).join(',');
    for (const [table, c] of [
      ['graph_snapshot', csvGraph],
      ['column_records', csvColumn],
      ['relation_snapshot', csvAll],
    ]) {
      await sql.run(
        'CREATE TABLE ' +
          table +
          '(' +
          (table === 'relation_snapshot'
            ? 'src VARCHAR,dst VARCHAR,kind VARCHAR,tenant VARCHAR,engine VARCHAR'
            : fields) +
          ')',
      );
      await sql.run('COPY ' + table + ' FROM ' + c + ' (FORMAT csv, HEADER false)');
    }
    for (const e of ontology.entities) {
      if (!/^[a-z][a-z_0-9]*$/.test(e.sqlView) || !/^\w+$/.test(e.name)) throw Error('invalid table');
      await sql.run(
        'CREATE VIEW ' +
          e.sqlView +
          ' AS SELECT * FROM ' +
          (e.storage === 'graph' ? 'graph_snapshot' : 'column_records') +
          ' WHERE kind=' +
          lit(e.name),
      );
    }
    await sql.run('SET enable_external_access=false');
    return { cypher, query, close };
  } catch (e) {
    await close();
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
