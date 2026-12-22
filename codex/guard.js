// PreToolUse for Codex: blocks writing outside the area that belongs to the session's role, and
// gives the wiki reminder before a commit. Codex lets a tool run when its hook fails, so every
// guard error here blocks instead (exit code 2); the reminder is only a nudge and never blocks.
// This also catches a missing or broken module below. If this file itself cannot start, the
// command in hooks.template.json blocks.
process.on("uncaughtException", block);
const path = require("node:path");
const { findViolation, realPath, shellTargets } = require("../core/guard.js");
const { rememberChoice, checkHandover } = require("../core/brief-handover.js");
const { checkCommitLinks } = require("../core/commit-links.js");
const { recordChoice, unverifiedBrief } = require("../core/acceptance.js");
const { pauseReason, beforeTool, afterTool } = require("../core/change-check.js");
const { wikiReminder } = require("../core/wiki-reminder.js");
const { roleText } = require("../core/role-text.js");
const { saveProgress } = require("../core/save-progress.js");
const { recentAction } = require("./answer.js");
const { applyAction } = require("./handover.js");
const { codexHome, findRoot, readInput, store } = require("./common.js");
const { patchTargets } = require("../core/patch-targets.js");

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
    if (input.hook_event_name === "PostToolUse") {
      const reason = afterTool(input, root, roles);
      if (reason) console.log(JSON.stringify({ decision: "block", reason: "double-agent: " + reason }));
      return;
    }
    const paused = pauseReason(roles, input.session_id);
    const action = paused ? undefined : recentAction(input);
    rememberChoice(roles, root, input.session_id, action?.write, action?.callId);
    const role = applyAction(action, roles, root, input.session_id);
    let additionalContext = action?.unverifiedBrief
      ? unverifiedBrief(input, root, roles, action.unverifiedBrief)
      : recordChoice(input, root, roles, action?.brief);
    if (action?.save) additionalContext = saveProgress(roles, input.session_id, action.callId);
    if (role && role !== roles.readRole(input.session_id)) {
      additionalContext = `double-agent: switched to the ${role} agent with the user's answer.\n\n${roleText(role)}`;
      roles.writeRole(input.session_id, role);
    }
    const waiting = action?.unverifiedBrief || action?.awaitingBrief;
    const reason = paused ?? (waiting ? waitForChoice(input) : undefined)
      ?? checkHandover(roles, root, input) ?? check(input, root, roles);
    if (reason) {
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: `double-agent: ${reason}` + (additionalContext ? "\n\n" + additionalContext : ""),
          },
        }),
      );
    } else if (additionalContext) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } }));
    }
  }
} catch (err) {
  block(err);
}

function block(err) {
  const reason = String(err.message).split("\n", 1)[0];
  process.stderr.write(`double-agent: the guard failed, so the call was blocked (${reason}). If its files are missing or damaged, the user must run the installer again.`);
  process.exit(2);
}

function waitForChoice(input) {
  if (SHELL_TOOLS.has(input.tool_name) && input.tool_input.command === "git status --short") return;
  if (["request_user_input_async", "sleep", "clock.sleep"].includes(input.tool_name)) return;
  return "Wait for a fresh brief choice before taking action.";
}

function check(input, root, roles) {
  let targets;
  if (input.tool_name === "apply_patch") {
    targets = patchTargets(input.tool_input.command, input.cwd);
  } else if (SHELL_TOOLS.has(input.tool_name)) {
    const result = shellTargets(input.tool_input.command, input.cwd, root, { CODEX_HOME: codexHome });
    if (result.reason) return result.reason;
    const issue = checkCommitLinks(input.tool_input.command, root, input.cwd);
    if (issue) return issue;
    targets = result.targets;
  } else {
    return null; // other tools write no project files
  }
  return ownFile(targets, root) ?? findViolation({
    role: roles.readRole(input.session_id), targets, root, rolesDir: roles.rolesDir(),
    sessionsDir: path.join(codexHome, "sessions"),
  }) ?? reminder(input, root, roles) ?? beforeTool(input, root, roles, targets);
}

function reminder(input, root, roles) {
  if (!SHELL_TOOLS.has(input.tool_name)) return null;
  try {
    return wikiReminder({ command: input.tool_input.command, root, cwd: input.cwd, sessionId: input.session_id, sessionFile: roles.sessionFile });
  } catch {
    return null;
  }
}

function ownFile(targets, root) {
  const real = (file) => realPath(file).toLowerCase();
  const inside = (file, folder) => file.startsWith(folder + path.sep);
  // .codex may be a link, so compare where the files really are.
  const folder = real(path.join(root, ".codex"));
  for (const name of targets) {
    const target = real(name);
    const own = OWN_FILES.find((file) => [path.join(root, file).toLowerCase(), real(path.join(root, file))].some((f) =>
      // A folder that holds them counts too: moving or deleting .codex removes the hooks.
      f === target || inside(target, f) || (inside(f, target) && (target === folder || inside(target, root.toLowerCase())))));
    if (own) return `"${own}" runs the double-agent guard; only the user changes it. If it needs updating, give them the command to run. Do not try another way to write it.`;
  }
  return null;
}
