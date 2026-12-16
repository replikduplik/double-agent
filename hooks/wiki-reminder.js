// PreToolUse for Claude Code: the wiki reminder of core/wiki-reminder.js.
const fs = require("node:fs");
const { sessionFile } = require("./role-store.js");
const { wikiReminder } = require("../core/wiki-reminder.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const reason = wikiReminder({ command: input.tool_input.command, root: process.env.CLAUDE_PROJECT_DIR, cwd: input.cwd, sessionId: input.session_id, sessionFile });

if (reason) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `double-agent: ${reason}` },
    }),
  );
}
