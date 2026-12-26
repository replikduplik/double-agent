// A user reply can authorize one brief in this project and session. Never
// infer acceptance from tool output, a commit request or a passing test.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { OPEN_SECTIONS, normalize, openBriefs } = require("./status.js");
const { skillDir, roleText } = require("./role-text.js");
const { realPath } = require("./guard.js");
const { nativePath } = require("./shell.js");
const { rememberChoice, rememberClarification, writeChoice } = require("./brief-handover.js");
const { lastQuestion, pickOption } = require("./last-question.js");
const { isFindingQuestion } = require("./review-question.js");
const { isChangeAnswer, changeChoice, planChange, moveCommand, checkChange, planRelink } = require("./brief-change.js");

const statusFile = root => path.join(root, "project", "status.md");
const key = text => createHash("sha256").update(text).digest("hex");
const grantFile = (store, root, session) =>
  store.sessionFile("roles", "acceptance-" + key(JSON.stringify([realPath(root), session])));
const acceptance = /^(?:denedim[, ]+çalışıyor|kabul ediyorum|i accept|i tested it[, ]+it works|tried it[, ]+works)$/;
const commitSuffix = /[,.! ]+(?:ama |but |ve |and )?(?:henüz )?(?:commit etme|commit et|commit edelim|don't commit|do not commit|commit it|commit)$/;

const dialogs = [
  { suffix: " tamamlandı. Nasıl devam edelim?", close: "Kabul et ve brief’i kapat", edit: "Düzenlemeye devam et", later: "Daha sonra deneyeceğim", review: "Idea incelesin" },
  { suffix: " is ready. How should we proceed?", close: "Accept and close brief", edit: "Keep editing", later: "I'll test later", review: "Ask Idea to review" },
  // A session started before an update may still have the two-choice prompt.
  { suffix: " işini kabul ediyor musun?", close: "Kabul et ve brief’i kapat", edit: "Düzenlemeye devam et" },
  { suffix: " — accept this work?", close: "Accept and close brief", edit: "Keep editing" },
];

const followUps = [
  { suffix: " — Idea incelemesi bitti. Nasıl devam edelim?", labels: ["Eksikleri düzelt", "Kararları netleştir", "Şimdilik bekle"] },
  { suffix: " — Idea review complete. What next?", labels: ["Fix the gaps", "Clarify decisions", "Wait for now"] },
];

function isBriefAnswer(answer) {
  return typeof answer === "string" && (isChangeAnswer(answer) || followUps.some(d => d.labels.includes(answer)) ||
    dialogs.some(d => answer === d.close || answer === d.edit || answer === d.later || answer === d.review));
}

// Require the full set of labels for this version of the question.
function briefChoice(question, options, answer, callId) {
  if (!callId || typeof question !== "string" || !Array.isArray(options)) return;
  const change = changeChoice(question, options, answer);
  if (change) return { change, id: key(callId) };
  for (const { suffix, labels } of followUps) {
    if (!question.endsWith(suffix)) continue;
    if (options.length !== labels.length || !labels.every(label => options.includes(label)) || !labels.includes(answer)) return;
    return { title: question.slice(0, -suffix.length), followUp: answer, id: key(callId) };
  }
  for (const { suffix, close, edit, later, review } of dialogs) {
    const standard = question.endsWith(suffix);
    // A warning can replace the completion sentence only for a read-only review.
    if (!standard && (!review || answer !== review)) continue;
    const labels = later ? [close, edit, later] : [close, edit];
    // Existing sessions may still show the original three options.
    if (review && options.length === 4) labels.push(review);
    if (options.length !== labels.length || !labels.every(label => options.includes(label)) || !labels.includes(answer)) return;
    if (!standard) return { review: true, reviewQuestion: question, id: key(callId) };
    return { title: question.slice(0, -suffix.length), close: answer === close, deferred: answer === later, review: answer === review, id: key(callId) };
  }
}

// The agent may correct the wrong link, never remove a row (planRelink).
function duplicateNotice(briefs, involved = () => true) {
  const files = [...new Set(briefs.map(b => b.file))].filter(file =>
    briefs.filter(b => b.file === file).length > 1 && involved(file));
  if (!files.length) return;
  const rows = files.map(file => briefs.filter(b => b.file === file)
    .map(b => "line " + b.line + " " + JSON.stringify(b.title)).join(" and ") + " link to " + file).join("; ");
  return "Keep all briefs open. Several open rows in project/status.md link to the same file: " + rows + ". " +
    "If a file in project/briefs that no row links to clearly fits one title, correct only that row's link yourself with one Edit or direct apply_patch and tell the user. " +
    "Otherwise ask which file is right. Never remove a row or change its title or note. The earlier answer authorized nothing, so after the correction ask that question again.";
}

const reviewKey = brief => key(JSON.stringify([brief.title, brief.file]));

function reviewable(root, brief) {
  const file = path.join(root, brief.file);
  const folder = path.join(realPath(root), "project", "briefs");
  return realPath(file).startsWith(folder + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
}

function saveChoice(file, choice, review) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ choice, review }), { mode: 0o600 });
}

function reviewRequest(root, matches, state, choice) {
  const brief = matches.length === 1 && matches[0];
  const duplicate = brief && duplicateNotice(openBriefs(statusText(root)), file => file === brief.file);
  if (duplicate) return duplicate;
  if (!brief || !brief.pending) {
    return "Keep all briefs open. Ask which pending brief to review before delegating.";
  }
  if (!OPEN_SECTIONS.has(brief.section)) {
    return 'Keep all briefs open. Explain that review requires a pending link under "## Open briefs" or "## Açık işler". Stop without reviewing or editing.';
  }
  if (!reviewable(root, brief)) {
    return "The pending brief is missing or outside project/briefs. Report it and stop without reviewing or editing.";
  }
  const instructions = fs.readFileSync(path.join(skillDir("idea"), "delivery-review.md"), "utf8").trim();
  // Only a grant has a "file" field. A review never authorizes closing a brief.
  saveChoice(state, choice, reviewKey(brief));
  return `Idea review requested for ${JSON.stringify(brief.file)}. Link title: ${JSON.stringify(brief.title)}.\n\n${instructions}`;
}

function reviewedBrief(root, briefs, review, title) {
  if (!review) return;
  const matches = briefs.filter(b => title === undefined ? reviewKey(b) === review : b.title === title);
  const brief = matches.length === 1 && matches[0];
  if (brief?.pending && OPEN_SECTIONS.has(brief.section) && reviewKey(brief) === review && reviewable(root, brief)) return brief;
}

function namesOtherBrief(text, briefs, reviewed) {
  const words = value => " " + normalize(value).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const question = words(text);
  return briefs.some(b => b !== reviewed && question.includes(words(b.title)));
}

function followReview(input, root, store, saved, answer, title) {
  const stop = "Keep the brief open. Stop without editing, accepting or committing.";
  const briefs = openBriefs(statusText(root));
  const brief = reviewedBrief(root, briefs, saved?.review, title);
  const duplicate = saved?.review && duplicateNotice(briefs, file => !brief || file === brief.file);
  if (duplicate) {
    // Keep the review so the choice can be repeated after the correction.
    const file = grantFile(store, root, input.session_id);
    saveChoice(file, readGrant(file)?.choice, saved.review);
    return (brief ? "" : "Cannot verify the reviewed brief. ") + duplicate;
  }
  if (!brief) return "Cannot verify the reviewed brief. " + stop;
  const target = JSON.stringify(brief.file);
  if (followUps.some(d => answer === d.labels[1])) {
    const instructions = roleText("idea");
    rememberClarification(store, input.session_id, brief.file);
    store.writeRole(input.session_id, "idea");
    return `Switched to Idea for ${target}. Ask about the first unresolved decision from the review, or what to clarify if none. Keep the brief open. Do not edit or commit.\n\n${instructions}`;
  }
  if (followUps.some(d => answer === d.labels[0])) {
    return `Stay in Build. Fix only confirmed gaps in agreed criteria for ${target}. Leave open decisions and unverified items alone. If nothing qualifies, explain and stop. After fixes rerun checks and ask for acceptance as usual on success. Keep the brief open. Do not commit.`;
  }
  return stop;
}

// Background events and replies still awaiting verification are not a new
// user request. Keep a pending review, but never carry over permission to close.
function expireAcceptance(input, root, store) {
  const file = grantFile(store, root, input.session_id);
  const saved = readGrant(file);
  if (saved?.change) saveChoice(file, saved.choice);
  else if (saved?.file) fs.rmSync(file, { force: true });
}

function recordAcceptance(input, root, store) {
  const file = grantFile(store, root, input.session_id);
  const normalized = normalize(input.prompt ?? "");
  const label = followUps.flatMap(d => d.labels).find(item => normalize(item) === normalized);
  const saved = readGrant(file);
  if (saved?.review && isFindingQuestion(normalized) && store.readRole(input.session_id) === "build") {
    const briefs = openBriefs(statusText(root));
    const brief = reviewedBrief(root, briefs, saved.review);
    if (brief && !namesOtherBrief(normalized, briefs, brief)) {
      return `Explain the finding from the existing review of ${JSON.stringify(brief.file)}. Do not edit, accept, commit or start another review. Wait for a separate follow-up choice.`;
    }
  }
  if (saved?.review || (label && saved?.review === null)) {
    // Keep the last dialog ID for replay protection. A null review has
    // expired and can only tell the next typed choice to stop.
    saveChoice(file, saved.choice, label ? undefined : null);
    if (label && store.readRole(input.session_id) === "build") {
      return followReview(input, root, store, saved, label);
    }
  } else if (saved?.change) {
    saveChoice(file, saved.choice);
  } else {
    fs.rmSync(file, { force: true });
  }
  const reply = normalized.replace(/^build:\s*/, "").replace(/[.!]+$/, "");
  // The terminal can deliver the label as plain text rather than a dialog event.
  const review = /^(?:idea incelesin|ask idea to review)(?::\s*(.+))?$/.exec(reply);
  if (review && store.readRole(input.session_id) === "build") {
    const matches = openBriefs(statusText(root)).filter(b => review[1]
      ? [b.title, path.posix.basename(b.file)].some(s => normalize(s) === review[1])
      : b.pending);
    return reviewRequest(root, matches, file);
  }
  // "I accept, commit it" is read first, so a commit request never becomes a name.
  const plain = acceptance.test(reply.replace(commitSuffix, ""));
  const named = plain ? null : /^(?:kabul ediyorum|i accept)(\s*:\s*|\s+)(.+)$/.exec(reply);
  if (!named && !plain) return;
  const open = openBriefs(fs.readFileSync(statusFile(root), "utf8"));
  if (!open.length) return;
  // Resolve a name before checking readiness. A different pending brief or
  // a duplicate title must never silently replace the user's target.
  // A title may itself end like a commit request, so try the reply with and without it.
  const names = named && [named[2], named[2].replace(commitSuffix, "")];
  const matches = named ? open.filter(b => [b.title, path.posix.basename(b.file)].some(s => names.includes(normalize(s))))
    : open.filter(b => b.pending);
  // Without a colon only an exact title or filename counts: "I accept the risk" is ordinary talk.
  if (named && !named[1].includes(":") && !matches.length) return;
  if ((!named && !matches.length) || (matches.length === 1 && !matches[0].pending)) {
    return "Keep all briefs open. The requested work is not awaiting user acceptance. Explain what remains and clarify what the user tested. Do not mark it ready based on this reply.";
  }
  if (matches.length !== 1) return 'Keep all briefs open. Ask which brief awaiting acceptance the user means. Request "I accept: <exact title or filename>" or "Kabul ediyorum: <title or filename>".';
  return grant(input, store, file, matches[0], open);
}

function grant(input, store, file, brief, briefs, choice) {
  const duplicate = duplicateNotice(briefs, name => name === brief.file);
  if (duplicate) {
    saveChoice(file, choice);
    return duplicate;
  }
  fs.mkdirSync(store.rolesDir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ file: brief.file, turn: input.turn_id, choice }), { mode: 0o600 });
  return `The user accepted only ${JSON.stringify(brief.file)}. Remove its open link without adding a completed list. Commit only if separately requested.`;
}

function readGrant(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

// Require the exact leading link title and a separator. Never guess from a
// lone pending brief, a partial title or a question naming another brief.
function reviewTargets(briefs, question) {
  const matches = briefs.filter(({ title }) => question.startsWith(title) &&
    /^(?:$|[,.:;!?](?:\s|$)|\s+[—–-]\s)/u.test(question.slice(title.length)));
  if (matches.length !== 1) return [];
  const rest = normalize(question.slice(matches[0].title.length));
  if (briefs.some(b => b !== matches[0] && rest.includes(normalize(b.title)))) return [];
  return matches;
}

// Guard and Stop can see the same late selection. Retain the pending review
// for a fresh answer, without retaining permission to close or move a brief.
function unverifiedBrief(input, root, store, callId) {
  const file = grantFile(store, root, input.session_id);
  const saved = readGrant(file);
  const id = key(callId);
  if (saved?.choice === id) return;
  saveChoice(file, id, saved?.review);
  return "This brief selection could not be verified in the current turn. Explain that to the user and ask once for a fresh choice using request_user_input_async for the current brief. If the target is unclear, ask which brief first. Do not act on the old answer, switch roles, edit or commit. On Skip or cancellation stop silently.";
}

function recordChoice(input, root, store, choice) {
  if (!choice || store.readRole(input.session_id) !== (choice.change ? "idea" : "build")) return;
  const file = grantFile(store, root, input.session_id);
  const saved = readGrant(file);
  if (saved?.choice === choice.id) return;
  if (choice.change) {
    saveChoice(file, choice.id);
    if (choice.change.cancel) return "Keep the brief unchanged. Stop without editing or committing.";
    const text = statusText(root);
    const briefs = openBriefs(text);
    const change = planChange(root, text, briefs, choice.change);
    if (!change) {
      const duplicate = duplicateNotice(briefs, name => name === choice.change.from.file);
      return duplicate ? "Cannot verify a unique unbuilt brief. " + duplicate
        : "Cannot verify a unique unbuilt brief or a free destination. Stop without editing or committing.";
    }
    fs.writeFileSync(file, JSON.stringify({ choice: choice.id, turn: input.turn_id, change }), { mode: 0o600 });
    const action = change.to
      ? "run " + moveCommand(change) + " from the project root, then replace only its link with the approved title and path."
      : "remove only the open row for " + change.from + " and keep the file intact.";
    return "Approved only for this unbuilt brief. From the project root, " + action + " Use a separate direct edit of project/status.md. Do not commit or offer Build.";
  }
  if (choice.followUp) {
    saveChoice(file, choice.id);
    return followReview(input, root, store, saved, choice.followUp, choice.title);
  }
  const briefs = openBriefs(statusText(root));
  const matches = choice.reviewQuestion ? reviewTargets(briefs, choice.reviewQuestion)
    : briefs.filter(b => b.title === choice.title);
  if (choice.close && matches.length === 1 && matches[0].pending) {
    return grant(input, store, file, matches[0], briefs, choice.id);
  }
  saveChoice(file, choice.id);
  if (choice.review) return reviewRequest(root, matches, file, choice.id);
  if (choice.deferred) return "Leave the brief open awaiting user acceptance. Stop without asking again or committing.";
  return choice.close ? "No unique pending brief matched. Keep all briefs open and clarify the target."
    : "Keep the brief open. Ask what needs to change if the user has not said.";
}

// An answer the user picked, in a dialog or as a number or label in chat.
function recordAnswer(input, root, store, { question, options, answer, id }) {
  if (options?.includes(answer)) rememberChoice(store, root, input.session_id, writeChoice(answer), id);
  return recordChoice(input, root, store, briefChoice(question, options, answer, id));
}

function recordReply(input, root, store) {
  const asked = lastQuestion(input);
  if (!asked) return;
  const answer = pickOption(asked, input.prompt);
  if (answer) return recordAnswer(input, root, store, { ...asked, answer });
  // "1, commit it" accepts the work too. The agent reads the commit request in the message itself.
  const label = pickOption(asked, normalize(input.prompt).replace(commitSuffix, ""));
  const choice = briefChoice(asked.question, asked.options, label, asked.id);
  if (choice?.close) return recordChoice(input, root, store, choice);
}

function accepted(input, root, store) {
  const saved = readGrant(grantFile(store, root, input.session_id));
  if (saved && (!saved.turn || saved.turn === input.turn_id)) return saved.file;
}

function statusText(root) {
  try {
    return fs.readFileSync(statusFile(root), "utf8").replaceAll("\r\n", "\n");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

// Only store identifiers, not status text, in per-call snapshots.
function protectedBriefs(text, allowed) {
  const briefs = openBriefs(text);
  const unique = allowed && briefs.filter(b => b.file === allowed).length === 1;
  return briefs.filter(b => !unique || b.file !== allowed || !b.pending).map(b => key(JSON.stringify([b.file, b.section])));
}

function consumeAcceptance(input, root, store, allowed, text) {
  if (allowed && !openBriefs(text).some(b => b.file === allowed) && accepted(input, root, store) === allowed) {
    const file = grantFile(store, root, input.session_id);
    const choice = readGrant(file)?.choice;
    // Codex may see the same reply before several tool calls in this turn.
    if (choice) fs.writeFileSync(file, JSON.stringify({ choice }), { mode: 0o600 });
    else fs.rmSync(file, { force: true });
  }
}

function lostBrief(before, text) {
  // A remaining link to the same file cannot stand in for a removed row.
  const counts = new Map();
  for (const id of protectedBriefs(text)) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of before) {
    if (!counts.get(id)) return true;
    counts.set(id, counts.get(id) - 1);
  }
  return false;
}

const keepOpen = 'Keep the unchecked brief in project/status.md until explicit user acceptance. For an unstarted brief, Idea needs separate withdrawal or rename approval. Mark it awaiting user acceptance only after the final phase and passing checks. For a pending brief, clarify acceptance with "I accept: <title or filename>" or "Kabul ediyorum: <title or filename>".';
const useEdit = "Cannot verify project/status.md before this command. Use Edit, Write or a direct apply_patch with complete matching lines. " + keepOpen;

// Preview only the status hunks. If context is ambiguous, require a more precise edit.
function previewPatch(command, cwd, status, text) {
  const lines = text.split("\n");
  let active = false;
  let found = false;
  let old = [], next = [];
  function flush() {
    if (old.length) {
      const matches = (_, i) => old.every((line, j) => lines[i + j] === line);
      const at = lines.findIndex(matches);
      if (at < 0 || lines.findLastIndex(matches) !== at) return false;
      lines.splice(at, old.length, ...next);
    } else if (next.some(line => /^##\s/.test(line))) return false;
    old = []; next = [];
    return true;
  }
  for (const line of command.split(/\r?\n/)) {
    if (line.startsWith("*** ") || line.startsWith("@@")) {
      if (active && !flush()) return;
      if (line.startsWith("@@") || line === "*** End of File") continue;
      if (active && line.startsWith("*** Move to:")) return;
      const m = /^\*\*\* (.*?): (.+)$/.exec(line);
      active = !!m && realPath(path.resolve(cwd, nativePath(m[2].trim()))).toLowerCase() === status.toLowerCase();
      if (active) found = true;
      if (active && m[1] !== "Update File") return;
    } else if (active) {
      if (!line.startsWith("+")) old.push(line.slice(1));
      if (!line.startsWith("-")) next.push(line.slice(1));
    }
  }
  if (found && flush()) return lines.join("\n");
}

function checkStatus(input, root, store, targets) {
  const status = realPath(statusFile(root));
  const tool = input.tool_input;
  const file = grantFile(store, root, input.session_id);
  const saved = readGrant(file);
  const change = saved?.change && saved.turn === input.turn_id && store.readRole(input.session_id) === "idea"
    ? saved.change : undefined;
  // A withdrawal never includes deleting its file, even as a second call.
  const touches = name => targets.some(t => {
    const target = realPath(t).toLowerCase();
    const brief = realPath(path.join(root, name)).toLowerCase();
    return brief === target || brief.startsWith(target + path.sep);
  });
  if (saved?.kept && touches(saved.kept)) return "The brief was withdrawn. Keep its file unchanged.";
  const removing = input.tool_name === "apply_patch"
    ? /^\*\*\* (?:Delete File|Move to): /m.test(tool.command)
    : /(?:^|[\s/;|&])(?:mv|rm|unlink|rmdir)\s/.test(tool.command ?? "");
  if (!change && removing && targets.length && openBriefs(statusText(root)).some(b => touches(b.file))) return keepOpen;
  // Inline scripts can write a status file without a shell redirection.
  const script = /status\.md/i.test(tool.command ?? "") &&
    /write_text|write_bytes|writeFile|\.write\s*\(|open\s*\([^\n]*['"][wax+]/.test(tool.command);
  if (!script && !targets.some(t => realPath(t).toLowerCase() === status.toLowerCase())) {
    if (change && targets.length) return checkChange(root, change, input, targets, statusText(root));
    return;
  }
  const text = statusText(root);
  const before = protectedBriefs(text, !saved?.turn || saved.turn === input.turn_id ? saved?.file : undefined);
  if (!before.length && !change) return;
  let next;
  if (input.tool_name === "Write") next = tool.content;
  if (input.tool_name === "Edit" && tool.old_string && typeof tool.new_string === "string") {
    const old = tool.old_string.replaceAll("\r\n", "\n");
    const replacement = () => tool.new_string.replaceAll("\r\n", "\n");
    next = tool.replace_all ? text.replaceAll(old, replacement) : text.replace(old, replacement);
  }
  if (input.tool_name === "apply_patch") next = previewPatch(tool.command, input.cwd, status, text);
  if (typeof next !== "string") return useEdit;
  if (change) {
    const result = checkChange(root, change, input, targets, text, next);
    if (result.step === "status") {
      const kept = change.to ? undefined : change.from;
      fs.writeFileSync(file, JSON.stringify({ choice: saved.choice, kept }), { mode: 0o600 });
    }
    return result;
  }
  if (lostBrief(before, next)) {
    const relink = planRelink(root, text, next);
    if (relink) return relink;
    const left = openBriefs(next);
    const current = openBriefs(text);
    const rows = (briefs, name) => briefs.filter(b => b.file === name).length;
    return duplicateNotice(current, name => rows(left, name) < rows(current, name)) ?? keepOpen;
  }
}

module.exports = { recordAcceptance, expireAcceptance, isBriefAnswer, briefChoice, recordAnswer, recordChoice, recordReply, unverifiedBrief, accepted, checkStatus, statusText, protectedBriefs, lostBrief, consumeAcceptance };
