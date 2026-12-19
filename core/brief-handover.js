// The user's brief choice and the next Build dialog can arrive in separate
// hook processes. Remember only identifiers and the Git baseline.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { OPEN_ITEM } = require("./session-context.js");
const { roleFromAnswer } = require("./role-switch.js");
const { verifyBrief } = require("./verify-brief.js");

const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const marker = (store, root, session) => store.sessionFile("roles", "brief-" + hash([fs.realpathSync(root), session]));

function writeChoice(answer) {
  if (typeof answer !== "string") return;
  const label = answer.replace(/ \((Recommended|Önerilen|Önerim)\)$/u, "");
  if (/^(Brief[’']i yaz ve commit et|Write and commit the brief)$/u.test(label)) return "commit";
  if (/^(Sadece brief[’']i yaz|Write the brief only)$/u.test(label)) return "write";
}

function openFiles(text) {
  return [...text.matchAll(OPEN_ITEM)].map(([, , link]) => path.posix.join("project", link))
    .filter(file => file.startsWith("project/briefs/"));
}

function rememberChoice(store, root, session, choice, call) {
  if (!choice || store.readRole(session) !== "idea") return;
  const file = marker(store, root, session);
  const id = hash(call);
  const previous = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8"));
  if (previous?.id === id) return;
  const state = { id };
  if (choice === "commit") {
    const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", timeout: 5000 });
    state.before = head.status === 0 ? head.stdout.trim() : "unborn";
    // A retry can start after the draft and its link were already written.
    // Compare against committed links so that the retry can still succeed.
    state.open = [];
    if (head.status === 0) {
      const status = spawnSync("git", ["show", state.before + ":./project/status.md"], { cwd: root, encoding: "utf8", timeout: 5000 });
      if (status.status === 0) state.open = openFiles(status.stdout).map(hash);
    }
  }
  fs.mkdirSync(store.rolesDir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
}

function checkHandover(store, root, input) {
  if (!["AskUserQuestion", "request_user_input_async"].includes(input.tool_name)) return;
  const switching = input.tool_input?.questions?.some(q =>
    q.options?.some(o => roleFromAnswer(typeof o === "string" ? o : o.label) === "build"));
  if (!switching || store.readRole(input.session_id) !== "idea") return;
  const file = marker(store, root, input.session_id);
  if (!fs.existsSync(file)) return;
  const { id, before, open } = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!before) return;
  try {
    const text = fs.readFileSync(path.join(root, "project/status.md"), "utf8");
    const added = openFiles(text).filter(name => !open.includes(hash(name)));
    if (!added.length) throw new Error("No new open brief was found.");
    for (const brief of added) verifyBrief(root, before, brief);
    fs.writeFileSync(file, JSON.stringify({ id }), { mode: 0o600 });
  } catch {
    return "Stay in Idea. The requested brief commit could not be verified. Report the Git result and stop without offering Build or a new session.";
  }
}

module.exports = { writeChoice, rememberChoice, checkHandover };
