// PostToolUse on AskUserQuestion: the user picked "Switch to idea" or "Switch to build" in a question.
// The agent may only offer the switch. This hook makes it, and only for the answer the user gave.
const fs = require("node:fs");
const path = require("node:path");
const { readRole, writeRole } = require("./role-store.js");
const { roleText } = require("./role-text.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const usesLayout = fs.existsSync(path.join(process.env.CLAUDE_PROJECT_DIR, "project", "status.md"));
const answers = Object.values(input.tool_response?.answers ?? {});
// Claude may add a mark such as "(Recommended)" to the option.
const role = answers.map((answer) => /^switch to (idea|build)(\s*\([^)]*\))?$/i.exec(String(answer).trim())?.[1].toLowerCase()).find(Boolean);

if (usesLayout && role && role !== readRole(input.session_id)) {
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
