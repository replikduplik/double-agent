// UserPromptSubmit for Codex: switches the role when the message starts with "idea:" or "build:",
// or when it is the user's answer "Switch to idea" or "Switch to build" to a question. Codex sends
// an answer as a new message, numbered like "1\. Switch to build".
const { roleText } = require("../core/role-text.js");
const { roleFromAnswer, roleFromPrefix } = require("../core/role-switch.js");
const { findRoot, readInput, store } = require("./common.js");

// If this fails, the message still goes through with a warning; the guard keeps the areas.
try {
  const input = readInput();
  const root = findRoot(input.cwd);

  if (root) {
    const roles = store(root);
    const prefix = roleFromPrefix(input.prompt);
    const answered = roleFromAnswer(String(input.prompt).trim().replace(/^\d+\\?\.\s*/, ""));
    const role = prefix?.role ?? answered;
    if (role && role !== roles.readRole(input.session_id)) {
      roles.writeRole(input.session_id, role);
      const how = prefix
        ? `The user switched roles with the "${prefix.word}:" prefix; the rest of the message is their request.`
        : "The user switched roles with their answer. Go on at once with what the question was about, in the new role. They need not type anything else.";
      console.log(`double-agent: switched to the ${role} agent. ${how}\n\n${roleText(role)}`);
    }
  }
} catch (err) {
  console.log(`double-agent could not read or change this session's role (${err.message}). Tell the user before anything else: a role they asked for may not be active, and writes outside the current role's area are still blocked.`);
}
