// UserPromptSubmit: a message that starts with "idea:" or "build:" switches the role. Also gives
// the agent its instructions after the user switched with the button above the prompt.
// If this fails, the message still goes through with a warning: the guard keeps enforcing the
// areas, and a blocked prompt would leave the user unable even to ask for help.
const fs = require("node:fs");

try {
  const store = require("./role-store.js");
  const { recordAcceptance } = require("../core/acceptance.js");
  const { resume } = require("../core/change-check.js");
  const { roleText } = require("../core/role-text.js");
  const { classifyPrefix, diagnosticContext } = require("../core/role-switch.js");
  const { usesLayout } = require("../core/guard.js");

  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const { role: prefixRole, word, diagnostic } = classifyPrefix(input.prompt) ?? {};

  if (usesLayout(process.env.CLAUDE_PROJECT_DIR)) {
    if (input.prompt?.trim()) resume(store, input.session_id);
    const current = store.readForPrompt(input.session_id, prefixRole);
    const role = prefixRole ?? current.role;
    const guidance = recordAcceptance(input, process.env.CLAUDE_PROJECT_DIR, store) ?? (diagnostic ? diagnosticContext(role) : "");
    if (role !== current.role || current.isNew) {
      store.writeRole(input.session_id, role);
      const how = prefixRole
        ? `with the "${word}:" prefix; the rest of the message is their request`
        : "with the button above the prompt";
      // The slash command loads the instructions by itself; the prefix and the button have to add them.
      const instructions = [`The user switched roles ${how}.`, roleText(role), guidance].filter(Boolean);
      reply(`double-agent: switched to the ${role} agent`, instructions.join("\n\n"));
    } else if (guidance) reply(undefined, guidance);
  }
} catch (err) {
  reply(
    `double-agent: the role could not be read or changed (${err.message}). The guard still applies.`,
    `double-agent could not read or change this session's role (${err.message}). Tell the user before anything else: a role they asked for may not be active, and writes outside the current role's area are still blocked.`,
  );
}

function reply(systemMessage, additionalContext) {
  console.log(JSON.stringify({ systemMessage, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }));
}
