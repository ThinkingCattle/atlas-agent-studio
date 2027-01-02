// The UI preview, AGENTS.md and the provider must agree, including whitespace.
export function buildSystemPrompt({ coreRules, systemPrompt }) {
  return [coreRules, systemPrompt]
    .filter((part) => part.trim().length > 0)
    .join("\n\n");
}

// OpenCode adds its own system messages (including AGENTS.md). Replace those
// wrappers once per call. Preserve the real user turn and all tool exchanges.
export function agentMessages(agent, card, history) {
  const messages = [{ role: "system", content: buildSystemPrompt(agent) }];
  const skills = agent.permissions.skills
    ? agent.skills
        .filter((s) => agent.useSkills.includes(s.name))
        .map(({ name, markdown }) => ({ name, markdown }))
    : [];
  const context = {};
  if (skills.length) context.skills = skills;
  if (card) {
    const { id, title, grain, unit, exclude, goals, tool } = card;
    context.capability = { id, title, grain, unit, exclude, goals, tool };
  }
  // The OpenAI-compatible adapter has no dedicated context role. Reference
  // data is a separate JSON message with user privileges, never system text.
  if (card || skills.length)
    messages.push({
      role: "user",
      content: JSON.stringify({ atlasContext: context }),
    });
  return messages.concat(
    history.filter((m) => m.role !== "system" && m.role !== "developer"),
  );
}
