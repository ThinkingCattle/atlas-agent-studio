// One entry decision per turn. The host provides the immutable card, never tool input.
export function proposal(card, query) {
  return card.goals.length
    ? {
        query,
        mode: card.goals.length === 1 ? "single" : "separate",
        goals: card.goals,
      }
    : { query };
}
export function argumentsFor(card, name) {
  const parameters = {
    type: "object",
    additionalProperties: false,
    properties: { query: { type: "string", minLength: 1, maxLength: 1500 } },
    required: ["query"],
  };
  if (name === "atlas_plan") {
    parameters.required.push("mode", "goals");
    parameters.properties.mode = {
      type: "string",
      enum: [card.goals.length === 1 ? "single" : "separate"],
    };
    parameters.properties.goals = {
      type: "array",
      minItems: card.goals.length,
      maxItems: card.goals.length,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["cap", "quote"],
        properties: {
          cap: { type: "string", enum: card.goals.map((g) => g.cap) },
          quote: { type: "string" },
        },
      },
    };
  }
  return parameters;
}
import { isDeepStrictEqual } from "node:util";
export function createGuard(card, original, rt, trace) {
  let catalog = false,
    used = false,
    answer;
  const args = proposal(card, original);
  const fail = (reason) => {
    throw Error("合同校验未通过 " + reason);
  };
  return {
    result: () => answer || fail("NO_RECEIPT"),
    async call(name, input) {
      if (used) fail("TURN_LIMIT");
      if (name === "atlas_catalog") {
        if (catalog || !isDeepStrictEqual(input, { query: original }))
          fail("CATALOG_LIMIT");
        catalog = true;
        const { id, title, grain, unit, exclude, goals } = card;
        trace("catalog", id);
        const summary = {
          status: "CATALOG",
          cards: [{ id, title, grain, unit, exclude, goals }],
        };
        if (Buffer.byteLength(JSON.stringify(summary)) > 4096)
          fail("OUTPUT_LIMIT");
        return summary;
      }
      used = true;
      if (name !== card.tool || !isDeepStrictEqual(input, args))
        fail("ORIGINAL_OR_GOALS");
      const result = await rt.tool(name, input, [], args);
      if (
        !result ||
        !["COMPLETE", "REVIEW", "DENY", "CLARIFY", "FAILED"].includes(
          result.status,
        )
      )
        fail("UNSEALED");
      if (Buffer.byteLength(JSON.stringify(result)) > 4096)
        fail("OUTPUT_LIMIT");
      if (result.status === "COMPLETE") {
        if (
          card.required.some(
            (k) => !Object.hasOwn(result, k) || result[k] == null,
          )
        )
          fail("MISSING_FIELD");
        if (
          card.goals.length &&
          !isDeepStrictEqual(
            result.items?.map((r) => r.cap),
            card.goals.map((g) => g.cap),
          )
        )
          fail("GOAL_MISMATCH");
      } else if (
        Object.keys(result).some(
          (k) => !["status", "reason", "code", "message", "source"].includes(k),
        )
      ) {
        fail("PARTIAL");
      }
      trace("terminal", result.status);
      answer = result;
      return result;
    },
  };
}
