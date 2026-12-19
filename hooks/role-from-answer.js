// PostToolUse on AskUserQuestion: verify a brief choice or switch roles.
// The agent may only offer the switch. This hook makes it, and only for the answer the user gave.
const fs = require("node:fs");
const { usesLayout } = require("../core/guard.js");
const store = require("./role-store.js");
const { readRole, writeRole } = store;
const { rememberChoice, writeChoice } = require("../core/brief-handover.js");
const { briefChoice, recordChoice } = require("../core/acceptance.js");
const { roleText } = require("../core/role-text.js");
const { roleFromAnswer } = require("../core/role-switch.js");
const { InvalidRoleRecord } = require("../core/role-store.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const answers = Object.values(input.tool_response?.answers ?? {});
const root = process.env.CLAUDE_PROJECT_DIR;
const questions = input.tool_input?.questions;
if (usesLayout(root) && questions?.length === 1 && answers.length === 1) {
  const { question, options } = questions[0];
  const answer = input.tool_response.answers[question];
  if (options?.some(o => o.label === answer)) {
    rememberChoice(store, root, input.session_id, writeChoice(answer), input.tool_use_id);
  }
  const choice = briefChoice(question, options?.map(o => o.label), input.tool_response.answers[question], input.tool_use_id);
  const additionalContext = recordChoice(input, root, store, choice);
  if (additionalContext) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }));
    return;
  }
}
const choices = answers.map(roleFromAnswer).filter(Boolean);
const role = choices.length === 1 ? choices[0] : undefined;

if (usesLayout(process.env.CLAUDE_PROJECT_DIR) && role) {
  try {
    if (role === readRole(input.session_id)) return;
  } catch (error) {
    if (!(error instanceof InvalidRoleRecord)) throw error;
    console.log(JSON.stringify({ continue: false, stopReason: "double-agent: " + error.message }));
    return;
  }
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
