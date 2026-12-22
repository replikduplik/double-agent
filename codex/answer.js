const fs = require("node:fs");
const path = require("node:path");
const { roleFromPrefix, roleFromAnswer } = require("../core/role-switch.js");
const { codexHome } = require("./common.js");
const { writeChoice } = require("../core/brief-handover.js");
const { isBriefAnswer, briefChoice } = require("../core/acceptance.js");

// The desktop app can deliver several answers together. Only the selected
// answer may change the role, never the title, option list or surrounding text.
const SAVE_SUFFIX = " (save:)";

function desktopChoice(text, includeVerifiedChoices = false) {
  if (typeof text !== "string") return;
  const match = /^<send_user_message_question_reply>\s*(\[[\s\S]*\])\s*<\/send_user_message_question_reply>$/.exec(text.trim());
  if (!match) return;
  try {
    let selected;
    const answers = JSON.parse(match[1]);
    for (const item of answers) {
      if (typeof item?.answer !== "string" || typeof item.question !== "string") return;
      const id = JSON.parse(item.questionItemId);
      if (!Array.isArray(id) || id.length !== 3 || id[0] !== "request_user_input_async") return;
      const [, callId, index] = id;
      if (typeof callId !== "string" || !callId || !Number.isSafeInteger(index) || index < 0) return;
      if (includeVerifiedChoices && item.answer.endsWith(SAVE_SUFFIX)) {
        if (answers.length !== 1 || index !== 0) return;
        return { save: true, callId, index, question: item.question, answer: item.answer };
      }
      const role = roleFromAnswer(item.answer);
      const newSession = includeVerifiedChoices && /^(?:Yeni oturum aç|Open a new session|New idea session)$/i.test(item.answer);
      const write = writeChoice(item.answer);
      if (write && answers.length !== 1) return;
      const brief = isBriefAnswer(item.answer);
      if (brief && (!includeVerifiedChoices || answers.length !== 1)) return;
      if (!role && !newSession && !brief && !write) continue;
      if (newSession && answers.length !== 1) return;
      if (selected) return;
      selected = { role, write, callId, index, question: item.question, answer: item.answer };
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
function sessionTail({ transcript_path: file, session_id: session, turn_id: turn }) {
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
    return text;
  } catch {
    return;
  }
}

function recentAction(input, text = sessionTail(input)) {
  const { session_id: session, turn_id: turn } = input;
  if (!text) return;
  try {
    if (!text.includes("<send_user_message_question_reply>") && !text.includes("<codex_delegation>")) return;
    // Work backwards from the latest user event. A later message, a turn
    // boundary, a partial record or a missing question invalidates the match.
    let choice, created, newerDialog = false;
    for (const line of text.trimEnd().split("\n").reverse()) {
      const { type, payload: p } = JSON.parse(line);
      if (!choice && type === "response_item" && p.type === "function_call" && p.name === "request_user_input_async") newerDialog = true;
      if (type === "event_msg" && ["task_started", "task_complete", "turn_aborted"].includes(p.type)) {
        // A reply in this turn can warrant a new question, never an action
        // based on an earlier turn. Do not read past the boundary.
        if (p.type === "task_started" && (!p.turn_id || p.turn_id === turn) &&
            choice?.index === 0 && isBriefAnswer(choice.answer)) {
          return newerDialog ? { awaitingBrief: true } : { unverifiedBrief: choice.callId };
        }
        return;
      }
      if (type === "event_msg" && p.type === "item_completed" && p.thread_id === session && p.turn_id === turn) {
        const item = p.item;
        if (item?.type === "McpToolCall" && item.server === "codex_app" && item.tool === "create_thread") {
          if (choice || created) return;
          created = createdIdeaThread(item);
          if (!created || created === session) return;
        }
        if (item?.type === "FunctionCallOutput" && item.namespace === "codex_app" && item.name === "create_thread") {
          if (choice || created || typeof item.output !== "string") return;
          const source = /^<codex_delegation>\s*<source_thread_id>([\w-]+)<\/source_thread_id>\s*<input>idea:/i.exec(item.output)?.[1];
          if (source && source !== session) return { source };
          return;
        }
      }
      if (type === "event_msg" && p.type === "item_completed" && p.item?.type === "UserMessage") {
        if (choice || p.thread_id !== session || p.turn_id !== turn || p.item.content.length !== 1) return;
        const part = p.item.content[0];
        if (part.type !== "text") return;
        choice = desktopChoice(part.text, true);
        if (!choice) return;
      }
      if (choice && type === "response_item" && p.type === "function_call" && p.call_id === choice.callId) {
        if (p.name !== "request_user_input_async") return;
        const questions = JSON.parse(p.arguments).questions;
        const question = questions[choice.index];
        if (question?.title !== choice.question || !Array.isArray(question.options) || !question.options.includes(choice.answer)) return;
        if (choice.save) {
          const [yes, no] = question.options;
          if (questions.length !== 1 || question.options.length !== 2 || yes !== choice.answer ||
              !yes.slice(0, -SAVE_SUFFIX.length).trim() || typeof no !== "string" || !no.trim() || no.includes("(save:)")) return;
          return { save: true, callId: choice.callId };
        }
        if (choice.write && questions.length === 1) return { write: choice.write, callId: choice.callId };
        if (choice.role) return { role: choice.role };
        if (isBriefAnswer(choice.answer)) {
          if (questions.length !== 1) return;
          const brief = briefChoice(question.title, question.options, choice.answer, choice.callId);
          if (brief) return { brief };
          return;
        }
        // Older dialogs have just the two destinations. Only the explicit
        // new-session reply can reach this branch, never the opt-out.
        const destinations = question.options.filter(o => o !== "Şimdilik geçme" && o !== "Not now");
        if (created && question.options.length <= 3 && destinations.length === 2 &&
            destinations.some(o => roleFromAnswer(o) === "idea")) return { created };
        return;
      }
    }
  } catch {
    // No usable transcript: keep enforcing the stored role.
  }
}

// Only the app's completed local tool result identifies the destination.
// An agent-authored prompt or a quoted thread id alone grants nothing.
function createdIdeaThread(item) {
  const { target, prompt } = item.arguments ?? {};
  if (item.status !== "completed" || item.result?.isError !== false || item.environmentId !== "local") return;
  if (target?.type !== "project" || target.environment?.type !== "local" || roleFromPrefix(prompt)?.role !== "idea") return;
  const result = JSON.parse(item.result.content[0].text);
  if (result.hostId === "local" && typeof result.threadId === "string" && /^[\w-]+$/.test(result.threadId)) return result.threadId;
}

module.exports = { desktopChoice, recentAction, sessionTail };
