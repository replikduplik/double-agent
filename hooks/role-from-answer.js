// PostToolUse on AskUserQuestion: the user picked "Switch to idea" or "Switch to build" in a question.
// The agent may only offer the switch. This hook makes it, and only for the answer the user gave.
const fs = require("node:fs");
const { usesLayout } = require("../core/guard.js");
const { readRole, writeRole } = require("./role-store.js");
const { roleText } = require("../core/role-text.js");
const { roleFromAnswer } = require("../core/role-switch.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const answers = Object.values(input.tool_response?.answers ?? {});
const role = answers.map(roleFromAnswer).find(Boolean);

if (usesLayout(process.env.CLAUDE_PROJECT_DIR) && role && role !== readRole(input.session_id)) {
  writeRole(input.session_id, role);
  console.log(
    JSON.stringify({
      systemMessage: `double-agent: switched to the ${role} agent`,
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `The user switched roles with their answer. Go on at once with what the question was about, in the new role. They need not press or type anything else.\n\n${roleText(role)}`,
      },
    }),
  );
}
