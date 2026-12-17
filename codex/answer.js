const fs = require("node:fs");
const path = require("node:path");
const { roleFromAnswer } = require("../core/role-switch.js");
const { codexHome } = require("./common.js");

// The desktop app can deliver several answers together. Only the selected
// answer may change the role, never the title, option list or surrounding text.
function desktopChoice(text) {
  if (typeof text !== "string") return;
  const match = /^<send_user_message_question_reply>\s*(\[[\s\S]*\])\s*<\/send_user_message_question_reply>$/.exec(text.trim());
  if (!match) return;
  try {
    let selected;
    for (const item of JSON.parse(match[1])) {
      if (typeof item?.answer !== "string" || typeof item.question !== "string") return;
      const id = JSON.parse(item.questionItemId);
      if (!Array.isArray(id) || id.length !== 3 || id[0] !== "request_user_input_async") return;
      const [, callId, index] = id;
      if (typeof callId !== "string" || !callId || !Number.isSafeInteger(index) || index < 0) return;
      const role = roleFromAnswer(item.answer);
      if (!role) continue;
      if (selected) return;
      selected = { role, callId, index, question: item.question, answer: item.answer };
    }
    return selected;
  } catch {
    // An incomplete or unfamiliar envelope is not a switch.
    return;
  }
}

// Mid-turn replies may reach the agent without a new UserPromptSubmit.
// Use only the tail of the hook-supplied session file. Never search for a
// transcript, persist text, or pass transcript contents on to the model.
function recentChoice({ transcript_path: file, session_id: session, turn_id: turn }) {
  if (!file || !session || !turn) return;
  try {
    const real = fs.realpathSync(file);
    const relative = path.relative(fs.realpathSync(path.join(codexHome, "sessions")), real);
    if (path.isAbsolute(relative) || relative.startsWith("..") || !path.basename(real).endsWith("-" + session + ".jsonl")) return;
    if (!fs.statSync(real).isFile()) return;
    const fd = fs.openSync(real, "r");
    let text;
    try {
      const { size } = fs.fstatSync(fd);
      const tail = Buffer.alloc(Math.min(size, 64 * 1024));
      const n = fs.readSync(fd, tail, 0, tail.length, size - tail.length);
      text = tail.toString("utf8", 0, n);
    } finally {
      fs.closeSync(fd);
    }
    if (!text.includes("<send_user_message_question_reply>")) return;
    // Work backwards from the latest user event. A later message, a turn
    // boundary, a partial record or a missing question invalidates the match.
    let choice;
    for (const line of text.trimEnd().split("\n").reverse()) {
      const { type, payload: p } = JSON.parse(line);
      if (type === "event_msg" && ["task_started", "task_complete", "turn_aborted"].includes(p.type)) return;
      if (type === "event_msg" && p.type === "item_completed" && p.item?.type === "UserMessage") {
        if (choice || p.thread_id !== session || p.turn_id !== turn || p.item.content.length !== 1) return;
        const part = p.item.content[0];
        if (part.type !== "text") return;
        choice = desktopChoice(part.text);
        if (!choice) return;
      }
      if (choice && type === "response_item" && p.type === "function_call" && p.call_id === choice.callId) {
        if (p.name !== "request_user_input_async") return;
        const question = JSON.parse(p.arguments).questions[choice.index];
        if (question?.title === choice.question && Array.isArray(question.options) && question.options.includes(choice.answer)) return choice.role;
        return;
      }
    }
  } catch {
    // No usable transcript: keep enforcing the stored role.
  }
}

module.exports = { desktopChoice, recentChoice };
