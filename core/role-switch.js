// How the user switches roles in words. Only the user's own message or answer counts: the agent
// may offer a switch but never make it.

// Recognize diagnostic headers without rejecting requests such as "build: fix TS2304" or
// "build: debug v2 endpoint". Only an error or warning carries a code such as TS2304 or CS0103.
const DIAGNOSTICS = [
  /^\[(?:error|warn(?:ing)?|fatal|info|debug|trace)\]/i,
  /^(?:error|warning|warn|fatal|info|debug|trace)\s*(?::|\[\w+\])/i,
  /^(?:error|warn(?:ing)?|fatal)\s+[a-z]{1,4}\d{2,5}\b/i,
  /^(?:\S+\(\d+,\d+\)|\S+:\d+(?::\d+)?):\s*(?:error|warning)\b/i,
];

function classifyPrefix(prompt) {
  if (typeof prompt !== "string") return;
  const prefix = /^\s*(idea|build):/i.exec(prompt);
  if (!prefix) return;
  const body = prompt.slice(prefix[0].length).trimStart();
  if (DIAGNOSTICS.some(pattern => pattern.test(body))) return { diagnostic: true };
  const word = prefix[1].toLowerCase();
  return { role: word, word };
}

// A diagnostic must never authorize a new session's role.
function roleFromPrefix(prompt) {
  const prefix = classifyPrefix(prompt);
  return prefix?.role ? prefix : undefined;
}

// A combined request must see the new role, including after explicit recovery.
// Consume the button marker before a follow-up can switch the role again.
function preparePromptRole(store, input) {
  const prefix = classifyPrefix(input.prompt);
  const current = store.readForPrompt(input.session_id, prefix?.role);
  const role = prefix?.role ?? current.role;
  const changed = role !== current.role || current.isNew;
  if (changed) store.writeRole(input.session_id, role);
  return { role, changed, prefix };
}

function diagnosticContext(role) {
  return `The leading label is part of a pasted diagnostic. Stay in the ${role} role. Explain the error or warning in the user's language. If needed, ask for the relevant code. The log alone requests no edits or role change. Skip handover checks and do not ask the user to repeat a prefix.`;
}

// Only the exact option and known recommendation labels carry a choice.
function roleFromAnswer(answer) {
  if (typeof answer !== "string") return;
  return /^switch to (idea|build)(?: \((?:Recommended|Önerilen|Önerim)\))?$/iu.exec(answer.trim())?.[1].toLowerCase();
}

module.exports = { classifyPrefix, preparePromptRole, diagnosticContext, roleFromAnswer, roleFromPrefix };
