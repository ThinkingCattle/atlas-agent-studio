import assert from "node:assert/strict";
import { hash } from "../core/history.mjs";
// Suggestions are derived from local, business-reviewed spans. Never mine raw names into exchange packs.
export function suggest(reviews, metrics) {
  const groups = new Map();
  for (const r of reviews) {
    assert(
      typeof r.family === "string" &&
        r.family &&
        ["regression", "check"].includes(r.split) &&
        typeof r.positive === "boolean",
    );
    assert(
      Object.hasOwn(metrics, r.key) &&
        /^[一-龥]{2,12}$/.test(r.span) &&
        !/(?:公司|部门|用户|账号|个人|本月|上月|企业|客户|名字)/.test(r.span),
    );
    const key = r.key + "/" + r.span;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const result = [];
  for (const [name, list] of groups) {
    const [key, phrase] = name.split("/");
    const count = (split) =>
      new Set(
        list
          .filter((x) => x.positive && x.split === split)
          .map((x) => x.family),
      ).size;
    const votes = count("regression"),
      checks = count("check");
    const leak = list.some((r) =>
      list.some((x) => x.family === r.family && r.split !== x.split),
    );
    const conflict = reviews.some(
      (x) => x.span === phrase && (!x.positive || x.key !== key),
    );
    const state = leak
      ? "LEAK"
      : conflict
        ? "CONFLICT"
        : votes < 2 || checks < 1
          ? "WEAK"
          : "REVIEW";
    result.push({
      key,
      phrase,
      votes,
      checks,
      state,
      id: hash([name, votes, checks, state]),
    });
  }
  return {
    schema: "atlas.language-trial.v1",
    deploy: false,
    proposals: result,
  };
}
export function candidate(reviews, metrics, approved) {
  const pack = suggest(reviews, metrics),
    ids = new Set(approved);
  assert(ids.size && ids.size === approved.length);
  const entries = pack.proposals
    .filter((p) => p.state === "REVIEW" && ids.has(p.id))
    .map(({ key, phrase }) => ({ key, phrase }));
  assert.equal(entries.length, ids.size, "未经确认、证据不足或存在冲突");
  return { schema: "atlas.approved-language.v1", entries };
}
