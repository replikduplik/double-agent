// PreToolUse: blocks writing outside the area that belongs to the session's role.
const fs = require("node:fs");
const path = require("node:path");
const { findViolation, realPath, shellTargets, usesLayout } = require("../core/guard.js");
const store = require("./role-store.js");
const { checkHandover } = require("../core/brief-handover.js");
const { checkCommitLinks } = require("../core/commit-links.js");
const { checkStatus } = require("../core/acceptance.js");
const { pauseReason, beforeTool, afterTool } = require("../core/change-check.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const root = realPath(process.env.CLAUDE_PROJECT_DIR);

// The plugin may be enabled everywhere; only projects that use the layout are guarded.
if (["PostToolUse", "PostToolUseFailure"].includes(input.hook_event_name)) {
  const reason = afterTool(input, root, store);
  if (reason) {
    const notice = "double-agent: " + reason.split("\n", 1)[0];
    console.log(JSON.stringify({ continue: false, stopReason: notice, systemMessage: notice }));
  }
} else if (usesLayout(root)) {
  const reason = pauseReason(store, input.session_id) ?? (input.tool_name === "AskUserQuestion"
    ? checkHandover(store, root, input)
    : check() ?? beforeTool(input, root, store));
  if (reason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: `double-agent: ${reason}`,
        },
      }),
    );
  }
}

function check() {
  let targets;
  if (input.tool_name === "Bash") {
    const result = shellTargets(input.tool_input.command, input.cwd, root);
    if (result.reason) return result.reason;
    const issue = checkCommitLinks(input.tool_input.command, root, input.cwd);
    if (issue) return issue;
    targets = result.targets;
  } else {
    targets = [path.resolve(input.cwd, input.tool_input.file_path ?? input.tool_input.notebook_path)];
  }
  return findViolation({ role: store.readRole(input.session_id), targets, root, rolesDir: store.rolesDir() }) ?? checkStatus(input, root, store, targets);
}
