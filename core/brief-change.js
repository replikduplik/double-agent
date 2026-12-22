// A single Idea decision about an unstarted brief. The hooks only verify
// the agent's tools. They never move a file or edit the project themselves.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { realPath } = require("./guard.js");
const { openBriefs } = require("./status.js");

const dialogs = [
  [/^Withdraw (.+) and keep the file\?$/, "Withdraw brief", "Keep unchanged"],
  [/^(.+) geri çekilsin ve dosya kalsın mı\?$/, "Brief’i geri çek", "Değiştirme"],
  [/^Rename (.+) to (.+)\?$/, "Rename brief", "Keep unchanged"],
  [/^(.+) yerine (.+) kullanılsın mı\?$/, "Brief’i yeniden adlandır", "Değiştirme"],
];

const isChangeAnswer = answer => dialogs.some(([, yes, no]) => answer === yes || answer === no);

function namedBrief(text) {
  const match = /^([^[\]\r\n]+) \(([\p{L}\p{N}_-]+\.md)\)$/u.exec(text);
  if (!match || match[1] !== match[1].trim()) return;
  return { title: match[1], file: "project/briefs/" + match[2], link: "[" + match[1] + "](briefs/" + match[2] + ")" };
}

function changeChoice(question, options, answer) {
  for (const [pattern, yes, no] of dialogs) {
    if (options.length !== 2 || options[0] !== yes || options[1] !== no) continue;
    const match = pattern.exec(question);
    if (!match) continue;
    if (answer === no) return { cancel: true };
    const from = namedBrief(match[1]);
    const to = match[2] && namedBrief(match[2]);
    if (answer === yes && from && (!match[2] || to)) return { from, to };
  }
}

const digest = data => createHash("sha256").update(data).digest("hex");
const exists = file => !!fs.lstatSync(file, { throwIfNoEntry: false });

function contents(root, relative) {
  const file = path.resolve(root, relative);
  if (realPath(file) !== path.resolve(realPath(root), relative) ||
      !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  return digest(fs.readFileSync(file));
}

// Bind approval to the exact status transition. Persist only relative paths
// and fingerprints, never the question, title or file contents.
function planChange(root, text, briefs, { from, to }) {
  if (realPath(path.join(root, "project/status.md")) !== path.join(realPath(root), "project/status.md")) return;
  const conflicts = (b, item) => b.file.toLowerCase() === item.file.toLowerCase() ||
    b.title.normalize().toLowerCase() === item.title.normalize().toLowerCase();
  const matches = briefs.filter(b => conflicts(b, from));
  const brief = matches.length === 1 && matches[0];
  if (!brief?.unstarted || brief.file !== from.file || brief.title !== from.title) return;
  if (to && (to.file === from.file || exists(path.join(root, to.file)) ||
      briefs.some(b => b !== brief && conflicts(b, to)))) return;
  const content = contents(root, from.file);
  if (!content) return;
  const lines = text.split("\n");
  const index = lines.findIndex(line => line.trim() === "- [ ] " + from.link);
  if (index < 0) return;
  if (to) lines[index] = lines[index].replace(from.link, () => to.link);
  else lines.splice(index, 1);
  return { from: from.file, to: to?.file, content, before: digest(text), after: digest(lines.join("\n")) };
}

const moveCommand = change => "mv -n " + change.from + " " + change.to;
const mismatch = "Stop. This operation does not match the approved unbuilt brief change. Check the files and ask again.";

function fileMatches(root, change) {
  if (change.to && exists(path.join(root, change.from))) return false;
  return contents(root, change.to ?? change.from) === change.content;
}

function checkChange(root, change, input, targets, text, next) {
  if (!input.tool_use_id || digest(text) !== change.before ||
      realPath(path.join(root, "project/status.md")) !== path.join(realPath(root), "project/status.md")) return mismatch;
  if (next !== undefined) {
    if (targets.length !== 1 || digest(next) !== change.after || !fileMatches(root, change)) return mismatch;
    return { ...change, step: "status" };
  }
  if (!change.to || targets.length !== 2 || input.tool_input.command !== moveCommand(change) || realPath(input.cwd) !== realPath(root) ||
      exists(path.join(root, change.to)) || contents(root, change.from) !== change.content) return mismatch;
  return { ...change, step: "move" };
}

// Correct one of several rows that link to the same file. Only its link may
// change, to an existing brief no row links to, so no brief leaves the list.
function planRelink(root, text, next) {
  const lines = text.split("\n"), after = next.split("\n");
  const changed = lines.flatMap((line, i) => line === after[i] ? [] : [i]);
  if (lines.length !== after.length || changed.length !== 1) return;
  const briefs = openBriefs(text);
  const from = briefs.find(b => b.line === changed[0] + 1);
  const to = openBriefs(next).find(b => b.line === changed[0] + 1);
  if (!from || !to || briefs.filter(b => b.file === from.file && b.section === from.section).length < 2) return;
  if (briefs.some(b => b.file.toLowerCase() === to.file.toLowerCase())) return;
  const link = b => "](" + b.link + ")";
  if (lines[changed[0]].replace(link(from), () => link(to)) !== after[changed[0]]) return;
  const content = contents(root, to.file);
  if (!content) return;
  return { step: "relink", from: to.file, content, before: digest(text), after: digest(next) };
}

function verifiedChange(root, change, status) {
  // An edit that failed leaves the rows as they were.
  if (change.step === "relink" && digest(status) === change.before) return true;
  const expected = change.step === "move" ? change.before : change.after;
  return digest(status) === expected && fileMatches(root, change);
}

module.exports = { isChangeAnswer, changeChoice, planChange, moveCommand, checkChange, planRelink, verifiedChange };
