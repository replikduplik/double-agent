// Stop can continue a turn once. A reminder never grants permission to build.
const fs = require("node:fs");
const { fileURLToPath } = require("node:url");
const { sessionTail, recentAction } = require("./answer.js");
const { unverifiedBrief } = require("../core/acceptance.js");
const { findRoot, readInput, store } = require("./common.js");
const { pauseReason } = require("../core/change-check.js");
const { verifyBrief } = require("../core/verify-brief.js");

// Check only the last question followed by a completed two-minute wait.
// A later reply, tool call or turn boundary invalidates the evidence.
function missedTimeout(input, tail) {
  if (!tail.includes("Sleep completed.")) return false;
  let output, elapsed, waited = false, accepted;
  for (const line of tail.trimEnd().split("\n").reverse()) {
    const { type, payload: p } = JSON.parse(line);
    if (type === "event_msg") {
      if (["turn_aborted", "task_started", "task_complete", "user_message"].includes(p.type)) return false;
      if (p.type === "item_completed" && (p.thread_id !== input.session_id ||
          p.turn_id !== input.turn_id || p.item?.type === "UserMessage")) return false;
      if (p.type === "item_completed" && p.item?.kind === "clock.sleep" && p.item.id === output) elapsed = true;
    }
    if (type !== "response_item") continue;
    if (p.role === "user" || p.type === "custom_tool_call") return false;
    if (p.type === "function_call_output") {
      if (!waited && p.output?.endsWith("Sleep completed.")) output = p.call_id;
      else if (waited && JSON.parse(p.output)?.accepted === true) accepted = p.call_id;
      else return false;
    }
    if (p.type !== "function_call") continue;
    if (!waited && elapsed && output && p.call_id === output && p.name === "sleep" &&
        JSON.parse(p.arguments).duration_ms === 120000) {
      waited = true;
      continue;
    }
    if (!accepted || p.call_id !== accepted || p.name !== "request_user_input_async") return false;
    const questions = JSON.parse(p.arguments).questions;
    const final = input.last_assistant_message ?? "";
    return questions.some(q => [q.title, ...(q.options ?? [])].some(part => !final.includes(part)));
  }
  return false;
}

function missedQuestion(input, root, tail) {
  if (input.last_assistant_message?.includes("Switch to build")) return false;
  if (!tail.includes("Verified brief commit ")) return false;

  // Only trust a completed verification from this turn. A later question
  // (including a skipped one), user message or failed command ends the search.
  for (const line of tail.trimEnd().split("\n").reverse()) {
    const { type, payload: p } = JSON.parse(line);
    if (type === "response_item" && p.type === "function_call" && p.name === "request_user_input_async") return false;
    if (type !== "event_msg") continue;
    if (["turn_aborted", "task_started", "task_complete"].includes(p.type)) return false;
    if (p.type !== "item_completed") continue;
    if (p.thread_id !== input.session_id || p.turn_id !== input.turn_id) return false;
    const item = p.item;
    if (item.type === "UserMessage") return false;
    if (item.type !== "CommandExecution") continue;
    if (item.status !== "completed" || item.exit_code !== 0) return false;
    const cmd = item.command.at(-1);
    if (!cmd.includes("verify-brief.js")) continue;
    const match = cmd.match(/\/core\/verify-brief\.js["']?\s+["']?(unborn|[a-f0-9]{40,64})["']?\s+["']?(project\/briefs\/[\w-]+\.md)["']?(?=\s|;|$)/);
    const cwd = item.cwd.startsWith("file:") ? fileURLToPath(item.cwd) : item.cwd;
    if (!match || fs.realpathSync(cwd) !== fs.realpathSync(root)) return false;
    const head = verifyBrief(root, match[1], match[2]);
    return item.aggregated_output.split("\n").includes("Verified brief commit " + head);
  }
  return false;
}

try {
  const input = readInput();
  if (input.stop_hook_active) return;
  const root = findRoot(input.cwd);
  if (!root) return;
  const roles = store(fs.realpathSync(root));
  if (pauseReason(roles, input.session_id)) return;
  const tail = sessionTail(input);
  if (!tail) return;
  const late = recentAction(input, tail)?.unverifiedBrief;
  if (late) {
    const reason = unverifiedBrief(input, root, roles, late);
    if (reason) console.log(JSON.stringify({ decision: "block", reason }));
  } else if (missedTimeout(input, tail)) {
    console.log(JSON.stringify({
      decision: "block",
      reason: "The two-minute wait ended without a reply. Leave the original question and all numbered options in one final chat message. Invite a later typed answer. Do not open a dialog, wait again or take action.",
    }));
  } else if (roles.readRole(input.session_id) === "idea" && missedQuestion(input, root, tail)) {
    console.log(JSON.stringify({
      decision: "block",
      reason: "The brief commit was verified. If all checks passed, use request_user_input_async now to offer Switch to build, a new session and Not now (Şimdilik geçme in Turkish). Follow the role's waiting rule. Do not repeat a skipped or answered question, commit again or switch automatically.",
    }));
  }
} catch {
  // Missing evidence or a failed Git check cannot authorize a handover.
}
