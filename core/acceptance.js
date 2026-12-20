// A user reply can authorize one brief in this project and session. Never
// infer acceptance from tool output, a commit request or a passing test.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { OPEN_ITEM } = require("./session-context.js");
const { skillDir } = require("./role-text.js");
const { realPath } = require("./guard.js");

const statusFile = root => path.join(root, "project", "status.md");
const key = text => createHash("sha256").update(text).digest("hex");
const grantFile = (store, root, session) =>
  store.sessionFile("roles", "acceptance-" + key(JSON.stringify([realPath(root), session])));
const normalize = text => text.normalize("NFC").toLowerCase().replaceAll("i\u0307", "i").trim();
const acceptance = /^(?:denedim[, ]+çalışıyor|kabul ediyorum|i accept|i tested it[, ]+it works|tried it[, ]+works)$/;
const commitSuffix = /[,.! ]+(?:ama |but )?(?:henüz )?(?:commit etme|commit et|commit edelim|don't commit|do not commit|commit it|commit)$/;

const dialogs = [
  { suffix: " tamamlandı. Nasıl devam edelim?", close: "Kabul et ve brief’i kapat", edit: "Düzenlemeye devam et", later: "Daha sonra deneyeceğim", review: "Idea incelesin" },
  { suffix: " is ready. How should we proceed?", close: "Accept and close brief", edit: "Keep editing", later: "I'll test later", review: "Ask Idea to review" },
  // A session started before an update may still have the two-choice prompt.
  { suffix: " işini kabul ediyor musun?", close: "Kabul et ve brief’i kapat", edit: "Düzenlemeye devam et" },
  { suffix: " — accept this work?", close: "Accept and close brief", edit: "Keep editing" },
];

function isBriefAnswer(answer) {
  return typeof answer === "string" && dialogs.some(d => answer === d.close || answer === d.edit || answer === d.later || answer === d.review);
}

// Require the full set of labels for this version of the question.
function briefChoice(question, options, answer, callId) {
  if (!callId || typeof question !== "string" || !Array.isArray(options)) return;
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

function openBriefs(text) {
  const briefs = [];
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s/.test(line)) section = normalize(line);
    const match = line.matchAll(OPEN_ITEM).next().value;
    if (!match) continue;
    const [, title, link, note] = match;
    const file = path.posix.join("project", link);
    if (!file.startsWith("project/briefs/")) continue;
    const pending = /^(?:[:—–-]\s*)?(?:awaiting user acceptance|kullanıcı (?:kabulü|onayı) bekleniyor)[.!]?$/u.test(normalize(note));
    briefs.push({ file, title, pending, section });
  }
  return briefs;
}

// A review is read-only. Never give the reviewer a stale or ambiguous target.
function reviewRequest(root, matches) {
  const brief = matches.length === 1 && matches[0];
  if (!brief || !brief.pending || brief.section !== "## open briefs") {
    return "Keep all briefs open. Ask which pending brief to review before delegating.";
  }
  const file = path.join(root, brief.file);
  const folder = path.join(realPath(root), "project", "briefs");
  if (!realPath(file).startsWith(folder + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    return "The pending brief is missing or outside project/briefs. Report it and stop without reviewing or editing.";
  }
  const instructions = fs.readFileSync(path.join(skillDir("idea"), "delivery-review.md"), "utf8").trim();
  return `Idea review requested for ${JSON.stringify(brief.file)}.\n\n${instructions}`;
}

function recordAcceptance(input, root, store) {
  const file = grantFile(store, root, input.session_id);
  fs.rmSync(file, { force: true });
  const reply = normalize(input.prompt ?? "").replace(/^build:\s*/, "").replace(/[.!]+$/, "");
  // The terminal can deliver the label as plain text rather than a dialog event.
  const review = /^(?:idea incelesin|ask idea to review)(?::\s*(.+))?$/.exec(reply);
  if (review && store.readRole(input.session_id) === "build") {
    const matches = openBriefs(statusText(root)).filter(b => review[1]
      ? [b.title, path.posix.basename(b.file)].some(s => normalize(s) === review[1])
      : b.pending);
    return reviewRequest(root, matches);
  }
  const named = /^(?:kabul ediyorum|i accept):\s*(.+)$/.exec(reply);
  if (!named && !acceptance.test(reply.replace(commitSuffix, ""))) return;
  const open = openBriefs(fs.readFileSync(statusFile(root), "utf8"));
  if (!open.length) return;
  const matches = named ? open.filter(b => [b.title, path.posix.basename(b.file)].some(s => normalize(s) === named[1]))
    : open.length === 1 ? open : open.filter(b => b.pending);
  if (matches.length !== 1) return 'Keep all briefs open. Ask which brief the user accepts. Request "I accept: <exact title or filename>" or "Kabul ediyorum: <title or filename>".';
  return grant(input, store, file, matches[0]);
}

function grant(input, store, file, brief, choice) {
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

function recordChoice(input, root, store, choice) {
  if (!choice || store.readRole(input.session_id) !== "build") return;
  const file = grantFile(store, root, input.session_id);
  if (readGrant(file)?.choice === choice.id) return;
  const briefs = openBriefs(statusText(root));
  const matches = choice.reviewQuestion ? reviewTargets(briefs, choice.reviewQuestion)
    : briefs.filter(b => b.title === choice.title);
  if (choice.close && matches.length === 1 && matches[0].pending) {
    return grant(input, store, file, matches[0], choice.id);
  }
  fs.mkdirSync(store.rolesDir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ choice: choice.id }), { mode: 0o600 });
  if (choice.review) return reviewRequest(root, matches);
  if (choice.deferred) return "Leave the brief open awaiting user acceptance. Stop without asking again or committing.";
  return choice.close ? "No unique pending brief matched. Keep all briefs open and clarify the target."
    : "Keep the brief open. Ask what needs to change if the user has not said.";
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
  return openBriefs(text).filter(b => b.file !== allowed).map(b => key(JSON.stringify([b.file, b.section])));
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
  const after = new Set(protectedBriefs(text));
  return before.some(id => !after.has(id));
}

const keepOpen = 'Keep the unchecked brief under "Open briefs" in project/status.md until explicit user acceptance. Add an awaiting user acceptance note. If the user already accepted, ask for "I accept: <title or filename>" or "Kabul ediyorum: <title or filename>".';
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
      active = !!m && realPath(path.resolve(cwd, m[2].trim())) === status;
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
  // Inline scripts can write a status file without a shell redirection.
  const script = /status\.md/i.test(tool.command ?? "") &&
    /write_text|write_bytes|writeFile|\.write\s*\(|open\s*\([^\n]*['"][wax+]/.test(tool.command);
  if (!script && !targets.some(t => realPath(t).toLowerCase() === status.toLowerCase())) return;
  const text = statusText(root);
  const before = protectedBriefs(text, accepted(input, root, store));
  if (!before.length) return;
  let next;
  if (input.tool_name === "Write") next = tool.content;
  if (input.tool_name === "Edit" && tool.old_string && typeof tool.new_string === "string") {
    const old = tool.old_string.replaceAll("\r\n", "\n");
    const replacement = () => tool.new_string.replaceAll("\r\n", "\n");
    next = tool.replace_all ? text.replaceAll(old, replacement) : text.replace(old, replacement);
  }
  if (input.tool_name === "apply_patch") next = previewPatch(tool.command, input.cwd, status, text);
  if (typeof next !== "string") return useEdit;
  if (lostBrief(before, next)) return keepOpen;
}

module.exports = { recordAcceptance, isBriefAnswer, briefChoice, recordChoice, accepted, checkStatus, statusText, protectedBriefs, lostBrief, consumeAcceptance };
