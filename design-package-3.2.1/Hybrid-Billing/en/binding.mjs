// Portable semantic contract. Names may change, grain and storage cannot silently change.
export function inspect(contract, ontology) {
  const diff = [],
    mapping = {},
    names = new Set();
  for (const { key, concept, storage } of contract.entities) {
    const hits = ontology.entities.filter((e) => e.concept === concept);
    const e = hits[0];
    const issue =
      hits.length === 0
        ? 'MISSING'
        : hits.length > 1
          ? 'AMBIGUOUS'
          : storage !== e.storage
            ? 'STORAGE'
            : !/^[a-zA-Z][a-zA-Z0-9_]{0,95}$/.test(e.name) || names.has(e.name)
              ? 'NAME'
              : null;
    if (issue) diff.push({ key, concept, issue });
    else {
      mapping[key] = e.name;
      names.add(e.name);
    }
  }
  return { ready: !diff.length, diff, mapping, renames: Object.entries(mapping).filter(([k, v]) => k !== v) };
}
export function resolveBindings(contract, ontology) {
  const { ready, mapping, diff } = inspect(contract, ontology);
  if (!ready) throw Error('incompatible ontology ' + JSON.stringify(diff).slice(0, 400));
  const rev = new Map(Object.entries(mapping).map(([a, b]) => [b, a]));
  return {
    physical: (k) => {
      if (!Object.hasOwn(mapping, k)) throw Error('unbound ' + k);
      return mapping[k];
    },
    logical: (p) => rev.get(p),
  };
}
