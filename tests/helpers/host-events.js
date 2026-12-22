// Send synthetic host events to the same Node entry points as the installed
// hooks. Tool inputs describe proposed actions. Never execute those actions.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { accepted } = require("../../core/acceptance.js");

const scripts = {
  claude: { start: "hooks/session-start.js", prompt: "hooks/role-from-prompt.js", answer: "hooks/role-from-answer.js", guard: "hooks/guard-area.js", command: "hooks/set-role.js" },
  codex: { start: "codex/session-start.js", prompt: "codex/prompt.js", guard: "codex/guard.js", stop: "codex/stop.js" },
};

function replay(project, { host, name, session, turn = "turn-1" }) {
  const { root, env, snapshot } = project;
  const store = project.store(host);
  assert.match(session, /^[\w-]+$/);
  const codex = host === "codex";
  const input = { session_id: session, cwd: root };
  if (codex) {
    const dir = path.join(env.CODEX_HOME, "sessions");
    fs.mkdirSync(dir, { recursive: true });
    input.transcript_path = path.join(dir, "rollout-sample-" + session + ".jsonl");
    input.turn_id = turn;
  }
  let number = 0;
  let state = snapshot(host, session);

  function run(script, event, fields, expected = {}) {
    const step = `${host} / ${name} / event ${++number} ${event} ${fields.tool_name ?? ""}`.trim();
    const fail = (field, want, got) => assert.fail(`${step}: ${field} expected ${want}, got ${got}`);
    const file = path.resolve(__dirname, "../..", scripts[host][script]);
    const result = spawnSync(process.execPath, [file], {
      cwd: root, env, encoding: "utf8", timeout: 10000, killSignal: "SIGKILL",
      input: JSON.stringify({ ...input, hook_event_name: event, ...fields }),
    });
    // Neither the hook output nor the environment belongs in failure logs.
    if (result.status !== (expected.exit ?? 0)) {
      fail("exit", expected.exit ?? 0, result.error?.code ?? result.signal ?? result.status);
    }
    const text = result.stdout.trim();
    let output, response;
    if (codex && (script === "prompt" || script === "start")) output = { additionalContext: text };
    else if (script === "command") output = {};
    else if (text) {
      try {
        response = JSON.parse(text);
        output = response.hookSpecificOutput;
      } catch {
        fail("output", "hook JSON", "invalid JSON");
      }
      if (!expected.pause && script !== "stop" && output?.hookEventName !== event) fail("output", event, "unexpected hook response");
    }
    if (expected.pause) {
      const reason = codex ? response?.decision === "block" && response.reason : response?.continue === false && response.stopReason;
      if (!reason || !expected.pause.test(reason)) fail("pause", expected.pause, "missing or different reason");
    }
    if (expected.reminder) {
      if (response?.decision !== "block" || !expected.reminder.test(response.reason)) {
        fail("reminder", expected.reminder, "missing or different reminder");
      }
    } else if (script === "stop" && text) fail("reminder", "none", "unexpected response");
    const context = output?.additionalContext ?? "";
    const permission = output?.permissionDecision ?? "allow";
    const next = snapshot(host, session);
    const role = expected.role ?? state.role;
    if (next.role !== role) fail("role", role, next.role);
    for (const key of ["files", "head", "index", "staged"]) {
      if (!isDeepStrictEqual(next[key], state[key])) fail(key, "unchanged", "changed");
    }
    const grant = accepted(input, root, store);
    if (grant !== expected.grant) fail("acceptance", expected.grant ?? "none", grant ? "unexpected grant" : "none");
    if (permission !== (expected.permission ?? "allow")) {
      fail("permission", expected.permission ?? "allow", ["allow", "deny", "ask"].includes(permission) ? permission : "unknown");
    }
    if (expected.reason && !expected.reason.test(output?.permissionDecisionReason ?? "")) {
      fail("denial reason", expected.reason, "missing or different reason");
    }
    if (expected.context ? !expected.context.test(context) : context !== "") {
      fail("instructions", expected.context ?? "none", context ? "unexpected instructions" : "none");
    }
    state = next;
    return { exit: result.status, output, state };
  }

  const start = expected => run("start", "SessionStart", { source: "startup" }, expected);
  const prompt = (text, expected) => run("prompt", "UserPromptSubmit", { prompt: text }, expected);
  const guard = (tool, expected) => run("guard", "PreToolUse", tool, expected);
  const after = (tool, expected) => run("guard", "PostToolUse", tool, expected);
  // Claude only. The script prints plain text, which Claude Code adds to the context.
  const command = (role, expected) => run("command", "UserPromptExpansion", { command_name: "double-agent:" + role }, expected);
  const stop = (fields, expected) => run("stop", "Stop", fields, expected);

  // Only call after an intentional fixture change between hook events.
  function checkpoint() {
    state = snapshot(host, session);
    return state;
  }

  function append(...events) {
    const lines = events.map(event => typeof event === "string" ? event : JSON.stringify(event));
    fs.appendFileSync(input.transcript_path, lines.join("\n") + "\n");
  }

  // In Codex a typed message opens a new turn, out of reach of earlier dialog replies.
  function newTurn() {
    if (codex) append(...["task_complete", "task_started"].map(type => ({ type: "event_msg", payload: { type } })));
  }

  function question({ id, title, options }) {
    const item = codex ? { title, options } : { question: title, options: options.map(label => ({ label })) };
    return {
      tool_name: codex ? "request_user_input_async" : "AskUserQuestion",
      tool_use_id: id, tool_input: { questions: [item] },
    };
  }

  function records(dialog, { missingQuestion, conflict } = {}) {
    const { id, title, selection } = dialog;
    const tool = question(dialog);
    if (missingQuestion) tool.tool_input.questions = [];
    const answers = selection === undefined ? {} : { [title]: selection };
    if (conflict) answers["Another question"] = conflict;
    if (!codex) return { tool: { ...tool, tool_response: { answers } } };
    const ask = tool.tool_name;
    const reply = Object.entries(answers).map(([question, answer], i) => ({
      questionItemId: JSON.stringify([ask, id, i]), question, answer,
    }));
    const text = "<send_user_message_question_reply>\n" + JSON.stringify(reply) + "\n</send_user_message_question_reply>";
    const call = { type: "response_item", payload: {
      type: "function_call", name: ask, call_id: id, arguments: JSON.stringify(tool.tool_input),
    } };
    const event = { type: "event_msg", payload: {
      type: "item_completed", thread_id: session, turn_id: turn,
      item: { type: "UserMessage", content: [{ type: "text", text }] },
    } };
    return { call, event, text };
  }

  function answer(dialog, expected, delivery = {}) {
    const { tool, call, event, text } = records(dialog, delivery);
    if (!codex) return run("answer", "PostToolUse", tool, expected);
    if (!delivery.missingQuestion) append(call);
    append(event);
    if (delivery.viaPrompt) prompt(text);
    return observeReply(expected);
  }

  // Codex may present the same transcript to the guard before several tools.
  function observeReply(expected) {
    const tool = { tool_name: "exec_command", tool_use_id: "probe-" + number, tool_input: { command: "git status --short" } };
    const observed = guard(tool, expected);
    after(tool, { grant: expected?.grant });
    return observed;
  }

  return { start, prompt, command, newTurn, answer, question, guard, after, checkpoint, observeReply, records, append, stop };
}

module.exports = { replay };
