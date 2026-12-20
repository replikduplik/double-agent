// UserPromptSubmit for Codex: switches the role when the message starts with "idea:" or "build:",
// or on a role choice in a numbered or structured desktop reply.
const { desktopChoice } = require("./answer.js");
const { rememberChoice } = require("../core/brief-handover.js");
const { recordAcceptance } = require("../core/acceptance.js");
const { resume } = require("../core/change-check.js");
const { saveProgress } = require("../core/save-progress.js");
const { roleText } = require("../core/role-text.js");
const { classifyPrefix, diagnosticContext, roleFromAnswer } = require("../core/role-switch.js");
const { findRoot, readInput, store } = require("./common.js");

// If this fails, the message still goes through with a warning; the guard keeps the areas.
try {
  const input = readInput();
  const root = findRoot(input.cwd);

  if (root) {
    const roles = store(root);
    if (input.prompt?.trim()) resume(roles, input.session_id);
    const acceptance = recordAcceptance(input, root, roles);
    if (acceptance) console.log(acceptance);
    const text = typeof input.prompt === "string" ? input.prompt.trim() : "";
    if (text === "save:") {
      console.log(saveProgress(roles, input.session_id));
      return;
    }
    const prefix = classifyPrefix(input.prompt);
    const current = roles.readForPrompt(input.session_id, prefix?.role);
    if (prefix?.diagnostic) {
      console.log(diagnosticContext(current.role));
      return;
    }
    const selection = desktopChoice(text);
    rememberChoice(roles, root, input.session_id, selection?.write, selection?.callId);
    const answered = selection?.role ?? roleFromAnswer(text.replace(/^\d+\\?\.\s*/, ""));
    const role = prefix?.role ?? answered;
    if (role && role !== current.role) {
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
