// PreToolUse for Codex: blocks writing outside the area that belongs to the session's role.
// Codex lets a tool run when its hook fails, so every error here blocks instead (exit code 2).
const { findViolation, realPath, shellTargets } = require("../core/guard.js");
const { findRoot, readInput, store } = require("./common.js");
const { patchTargets } = require("./patch-targets.js");

const SHELL_TOOLS = new Set(["Bash", "exec_command", "shell"]);

try {
  const input = readInput();
  const found = findRoot(input.cwd);
  // Only projects that use the layout are guarded.
  if (found) {
    const root = realPath(found);
    const roles = store(root);
    const reason = check(input, root, roles);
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
} catch (err) {
  process.stderr.write(`double-agent: the guard failed, so the call was blocked (${err.message}).`);
  process.exit(2);
}

function check(input, root, roles) {
  let targets;
  if (input.tool_name === "apply_patch") {
    targets = patchTargets(input.tool_input.command, input.cwd);
  } else if (SHELL_TOOLS.has(input.tool_name)) {
    const result = shellTargets(input.tool_input.command, input.cwd, root);
    if (result.reason) return result.reason;
    targets = result.targets;
  } else {
    return null; // other tools write no project files
  }
  return findViolation({ role: roles.readRole(input.session_id), targets, root, rolesDir: roles.rolesDir() });
}
