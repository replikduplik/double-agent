// SessionStart: gives Claude its role and where the project stands, and warns when status.md needs care.
const fs = require("node:fs");
const { sessionContext } = require("../core/session-context.js");
const store = require("./role-store.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const result = sessionContext({ root: process.env.CLAUDE_PROJECT_DIR, source: input.source, sessionId: input.session_id, store });

if (result) {
  const output = {
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: result.context.join("\n\n") },
  };
  if (result.notices.length > 0 && input.source !== "compact") {
    output.systemMessage = result.notices.map((n) => `double-agent: ${n}`).join("\n");
  }
  console.log(JSON.stringify(output));
}
