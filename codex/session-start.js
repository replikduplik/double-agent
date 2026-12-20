// SessionStart for Codex: gives the agent its role and where the project stands. Codex adds plain
// text on stdout to the context; it has no line for notices to the user, so the context asks the
// agent to tell them.
const { saveChoiceText } = require("../core/role-text.js");
const { sessionContext } = require("../core/session-context.js");
const { findRoot, readInput, store } = require("./common.js");

const input = readInput();
const root = findRoot(input.cwd);
if (root) {
  const result = sessionContext({ root, source: input.source, sessionId: input.session_id, store: store(root) });
  if (result) console.log([...result.context, saveChoiceText()].join("\n\n"));
}
