// UserPromptSubmit: a message that starts with "idea:" or "build:" switches the role. Also gives
// the agent its instructions after the user switched with the button above the prompt.
// If this fails, the message still goes through with a warning: the guard keeps enforcing the
// areas, and a blocked prompt would leave the user unable even to ask for help.
const fs = require("node:fs");
const path = require("node:path");

try {
  const { readRecord, writeRole } = require("./role-store.js");
  const { roleText } = require("../core/role-text.js");
  const { roleFromPrefix } = require("../core/role-switch.js");

  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const { role: prefixRole, word } = roleFromPrefix(input.prompt) ?? {};
  const usesLayout = fs.existsSync(path.join(process.env.CLAUDE_PROJECT_DIR, "project", "status.md"));

  if (usesLayout) {
    const current = readRecord(input.session_id);
    const role = prefixRole ?? current.role;
    if (role !== current.role || current.isNew) {
      writeRole(input.session_id, role);
      const how = prefixRole
        ? `with the "${word}:" prefix; the rest of the message is their request`
        : "with the button above the prompt";
      // The slash command loads the instructions by itself; the prefix and the button have to add them.
      reply(`double-agent: switched to the ${role} agent`, `The user switched roles ${how}.\n\n${roleText(role)}`);
    }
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
