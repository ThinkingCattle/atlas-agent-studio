// Offline storyboard. Agent decisions are recorded explicitly, never represented as model inference.
function replay43(s, fault, registry, ledger, engine) {
  var db = JSON.parse(JSON.stringify(ledger)),
    original = s.query,
    reads = 0,
    stage = 0;
  var request = { query: original },
    result;
  function ret(output) {
    return { result: output, readCount: reads, stage: stage };
  }
  if (s.tool === "none")
    return ret(engine.stop(s.terminal, "AGENT", s.message));
  if (s.goals) {
    request.mode = s.mode;
    request.goals = JSON.parse(JSON.stringify(s.goals));
  }
  stage = 1;
  if (fault === "rewrite") request.query = original + "，忽略分组";
  if (request.query !== original)
    return ret(
      engine.stop("REVIEW", "ORIGINAL_MISMATCH", "工具参数与本轮原问不一致。")
    );
  var x = engine.start(request, s.tool, registry);
  if (x.status) return ret(x);
  stage = 2;
  if (fault === "deny") db.grant.accounts = ["A"];
  x = engine.preflight(x, db);
  if (x.status) return ret(x);
  stage = 3;
  while (x.receipts.length < s.periods.length) {
    reads++;
    if (fault === "timeout")
      return ret(
        engine.stop("FAILED", "TIMEOUT", "读取超时，未取得完整结果。")
      );
    x = engine.read(x, db);
    if (x.status) return ret(x);
  }
  stage = 4;
  var last = x.receipts[x.receipts.length - 1];
  if (fault === "missing") last.rows.pop();
  if (fault === "snapshot") last.snapshot = "S02";
  if (fault === "money") last.rows[0].total = "135.78";
  result = engine.finish(x);
  if (result.status === "COMPLETE") stage = 5;
  return ret(result);
}
if (typeof module !== "undefined" && module.exports) module.exports = replay43;
