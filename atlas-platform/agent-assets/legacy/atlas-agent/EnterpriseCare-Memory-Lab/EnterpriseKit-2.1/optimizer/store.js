import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { digest, revision, evaluate } from "./core.js";
import { remember, dataFiles } from "../memory/link.js";
import { artifact } from "../src/build.js";
export const read = (p) => JSON.parse(readFileSync(p, "utf8"));
export function store(root, tenant) {
  if (!/^[A-Z][A-Z0-9_-]{0,31}$/.test(tenant)) throw Error("租户标识无效");
  const dir = join(root, tenant);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "state.json"),
    lock = join(dir, "write.lock");
  const current = () => {
    const s = existsSync(path)
      ? read(path)
      : {
          tenant,
          active: { aliases: {}, revision: revision({}) },
          history: [],
          events: [],
        };
    if (s.tenant !== tenant || revision(s.active.aliases) !== s.active.revision)
      throw Error("活动配置与当前构建不匹配");
    return s;
  };
  function update(action, operator, modify) {
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(operator || ""))
      throw Error("需要审核人标识");
    writeFileSync(lock, String(process.pid), { flag: "wx" });
    try {
      const s = current(),
        prev = s.active.revision;
      modify(s);
      s.events.push({
        action,
        operator,
        at: new Date().toISOString(),
        from: prev,
        to: s.active.revision,
      });
      const tmp = path + "." + randomUUID();
      writeFileSync(tmp, JSON.stringify(s, null, 2));
      renameSync(tmp, path);
      return s;
    } finally {
      unlinkSync(lock);
    }
  }
  async function preview(inputDir) {
    const s = current();
    const inputs = dataFiles(inputDir);
    const v = await evaluate(tenant, s.active.aliases, ...inputs);
    v.recordedAt = new Date().toISOString();
    const id = digest(v);
    writeFileSync(join(dir, id + ".json"), JSON.stringify(v, null, 2), {
      flag: "wx",
    });
    if (v.approvedForLocal && tenant === "DEMO")
      writeFileSync(join(dir, id + ".zip"), artifact(v.aliases).bytes);
    const experience = remember(root, tenant, v, inputs, v.recordedAt);
    return { id, report: v, experience };
  }
  function promote(id, operator) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error("报告编号无效");
    return update("activate", operator, (s) => {
      const v = read(join(dir, id + ".json"));
      if (
        digest(v) !== id ||
        v.tenant !== tenant ||
        v.base !== s.active.revision ||
        !v.approvedForLocal ||
        revision(v.aliases) !== v.revision
      )
        throw Error("报告变化、已过期或未通过门禁");
      s.history.push(s.active);
      s.active = { aliases: v.aliases, revision: v.revision, id };
    });
  }
  function rollback(operator) {
    return update("rollback", operator, (s) => {
      const prev = s.history.pop();
      if (!prev || revision(prev.aliases) !== prev.revision)
        throw Error("没有可用的历史版本");
      s.active = prev;
    });
  }
  return { current, preview, promote, rollback };
}
