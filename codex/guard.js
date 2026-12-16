// PreToolUse for Codex: blocks writing outside the area that belongs to the session's role.
// Codex lets a tool run when its hook fails, so every error here blocks instead (exit code 2).
const path = require("node:path");
const { findViolation, realPath, shellTargets } = require("../core/guard.js");
const { findRoot, readInput, store } = require("./common.js");
const { patchTargets } = require("./patch-targets.js");

const SHELL_TOOLS = new Set(["Bash", "exec_command", "shell"]);
// The copy of double-agent in the project and the hooks that run it. Codex runs a changed script
// without asking again, so the agent must not be able to edit its own guard.
const OWN_FILES = [path.join(".codex", "hooks.json"), path.join(".codex", "double-agent")];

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
  return ownFile(targets, root) ?? findViolation({ role: roles.readRole(input.session_id), targets, root, rolesDir: roles.rolesDir() });
}

function ownFile(targets, root) {
  for (const target of targets) {
    const relative = path.relative(root, realPath(target)).toLowerCase();
    // A folder that holds them counts too: moving or deleting .codex removes the hooks.
    const own = OWN_FILES.find((file) => relative === file || relative.startsWith(file + path.sep) || (relative !== "" && file.startsWith(relative + path.sep)));
    if (own) return `"${own}" runs the double-agent guard; only the user changes it. If it needs updating, give them the command to run. Do not try another way to write it.`;
  }
  return null;
}
