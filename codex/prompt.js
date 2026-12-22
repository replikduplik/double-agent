// UserPromptSubmit for Codex: switches the role when the message starts with "idea:" or "build:",
// or on a role choice in a numbered or structured desktop reply.
const { desktopChoice } = require("./answer.js");
const { rememberChoice } = require("../core/brief-handover.js");
const { recordAcceptance, expireAcceptance } = require("../core/acceptance.js");
const { resume } = require("../core/change-check.js");
const { saveProgress } = require("../core/save-progress.js");
const { roleText } = require("../core/role-text.js");
const { preparePromptRole, diagnosticContext, roleFromAnswer } = require("../core/role-switch.js");
const { findRoot, readInput, store } = require("./common.js");

// If this fails, the message still goes through with a warning; the guard keeps the areas.
try {
  const input = readInput();
  const root = findRoot(input.cwd);

  if (root) {
    const roles = store(root);
    if (input.prompt?.trim()) resume(roles, input.session_id);
    const text = typeof input.prompt === "string" ? input.prompt.trim() : "";
    const { role: current, changed, prefix } = preparePromptRole(roles, input);
    if (changed && prefix?.role) {
      console.log(`double-agent: switched to the ${current} agent. The user switched roles with the "${prefix.word}:" prefix; the rest of the message is their request.\n\n${roleText(current)}`);
    }
    // The guard verifies brief answers against the original dialog on the next tool call.
    const acceptance = text.startsWith("<send_user_message_question_reply>")
      ? expireAcceptance(input, root, roles)
      : recordAcceptance(input, root, roles);
    if (acceptance) console.log(acceptance);
    if (text === "save:") {
      console.log(saveProgress(roles, input.session_id));
      return;
    }
    if (prefix?.role) return;
    if (prefix?.diagnostic) {
      console.log(diagnosticContext(current));
      return;
    }
    const selection = desktopChoice(text);
    rememberChoice(roles, root, input.session_id, selection?.write, selection?.callId);
    const answered = selection?.role ?? roleFromAnswer(text.replace(/^\d+\\?\.\s*/, ""));
    if (answered && answered !== current) {
      roles.writeRole(input.session_id, answered);
      console.log(`double-agent: switched to the ${answered} agent. The user switched roles with their answer. Go on at once with what the question was about, in the new role. They need not type anything else.\n\n${roleText(answered)}`);
    }
  }
} catch (err) {
  console.log(`double-agent could not read or change this session's role (${err.message}). Tell the user before anything else: a role they asked for may not be active, and writes outside the current role's area are still blocked.`);
}
