import { openDB } from "./store.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const [scope, action, ...args] = process.argv.slice(2);
const db = openDB();
try {
  if (!["work", "practice"].includes(scope))
    throw Error(
      "node cli.mjs work|practice status|import|label|evaluate|report|ask|promote|rollback|export",
    );
  const w = db.state(scope);
  const act = (method, data) => db.act(scope, w.revision, method, data);
  const show = (x) => console.log(JSON.stringify(x, null, 2));
  switch (action) {
    case "status":
      show({ ...w, targets: undefined, review: w.review?.ticket });
      break;
    case "import":
      show(act(action, { content: readFileSync(args[0], "utf8") }));
      break;
    case "label":
      act(action, {
        id: args[0],
        decision: args[1],
        split: args[2],
        target: args[3],
        key: args[4],
      });
      break;
    case "evaluate": {
      const result = act(action);
      show(result);
      if (!result.pass) process.exitCode = 2;
      break;
    }
    case "report":
      show(db.report(scope, args[0] || w.review?.ticket || ""));
      break;
    case "ask":
      show(db.compare(scope, args[0], args[1] || "query"));
      break;
    case "promote":
      act(action, { ticket: args[0] });
      console.log(db.state(scope).active);
      break;
    case "rollback":
      act(action, { current: args[0], previous: args[1] });
      console.log(db.state(scope).active);
      break;
    case "export": {
      const { bytes, filename } = db.download(scope, args[0] || "active");
      writeFileSync(filename, bytes, { flag: "wx" });
      console.log(filename);
      break;
    }
    default:
      throw Error("命令无效，请参阅 README.md");
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  db.close();
}
