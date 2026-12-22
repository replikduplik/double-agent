// Compare protected files around each supported tool call. Store only relative
// names and metadata outside the checkout. Never restore or stage user files.
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { accepted, checkStatus, statusText, protectedBriefs, lostBrief, consumeAcceptance } = require("./acceptance.js");
const { verifiedChange } = require("./brief-change.js");
const { protectedPath } = require("./guard.js");
const { InvalidRoleRecord } = require("./role-store.js");

function listFiles(root, role) {
  if (role === "idea") {
    const git = spawnSync("git", ["--no-optional-locks", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."],
      { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 5000 });
    if (git.status === 0 && !git.error) return git.stdout.split("\0").filter(Boolean).map(file => path.normalize(file));
    if (git.error || fs.existsSync(path.join(root, ".git"))) throw new Error("cannot list protected files");
  }
  // Include ignored briefs. Without Git, skip dependencies and repository internals.
  const files = [];
  function walk(dir) {
    for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (item.name === ".git" || item.name === "node_modules") continue;
      const file = path.join(dir, item.name);
      if (!protectedPath(role, file)) continue;
      if (item.isDirectory()) walk(file);
      else files.push(file);
    }
  }
  walk("");
  return files;
}

function snapshot(root, role) {
  const entries = new Map();
  for (const file of listFiles(root, role)) {
    if (!protectedPath(role, file)) continue;
    const stat = fs.lstatSync(path.join(root, file), { bigint: true, throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) entries.set(file, [stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino].join(":"));
  }
  return entries;
}

// Use the same protected store as role records. A failed or interrupted tool
// may leave a snapshot behind, covered by the store's existing age cleanup.
function stateFile(store, session, kind, id = "") {
  const key = createHash("sha256").update(JSON.stringify([session, id])).digest("hex");
  return store.sessionFile("roles", kind + "-" + key);
}

function resume(store, session) {
  fs.rmSync(stateFile(store, session, "paused"), { force: true });
}

function pauseReason(store, session) {
  const paused = stateFile(store, session, "paused");
  if (fs.existsSync(paused)) return fs.readFileSync(paused, "utf8");
}

function beforeTool(input, root, store, targets) {
  const change = checkStatus(input, root, store, targets);
  if (typeof change === "string") return change;
  if (!input.tool_use_id) return;
  const role = store.readRole(input.session_id);
  const file = stateFile(store, input.session_id, "before", input.tool_use_id);
  const entries = [...snapshot(root, role)];
  const allowed = accepted(input, root, store);
  const briefs = protectedBriefs(statusText(root), allowed);
  fs.mkdirSync(store.rolesDir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ role, switched: store.lastSwitch(input.session_id), entries, briefs, allowed, change }), { mode: 0o600 });
}

function afterTool(input, root, store) {
  if (!input.tool_use_id) return;
  const file = stateFile(store, input.session_id, "before", input.tool_use_id);
  if (!fs.existsSync(file)) return;
  let reason, roleReason;
  try {
    const { role, switched, entries, briefs = [], allowed, change } = JSON.parse(fs.readFileSync(file, "utf8"));
    roleReason = restoreRole(input, store, role, switched);
    reason = compare(root, role, entries);
    const status = statusText(root);
    if (change) {
      if (!verifiedChange(root, change, status)) {
        reason = ["Could not verify the approved brief change for " + change.from + " in project/status.md.", reason].filter(Boolean).join(" ");
      }
    } else if (lostBrief(briefs, status)) {
      reason = ["An open brief left project/status.md without user acceptance.", reason].filter(Boolean).join(" ");
    }
    consumeAcceptance(input, root, store, allowed, status);
  } catch {
    reason = "Could not verify protected files after the tool ran.";
  }
  if (reason || roleReason) {
    // The first line is also shown above Claude's prompt. Keep agent instructions
    // separate so the user sees the paths even when the turn ends immediately.
    reason = "Session paused. " + [roleReason, reason].filter(Boolean).join(" ") + (roleReason ? " No files were undone." : " Nothing was undone.") + " Review the changes before replying.\n" +
      "Make no more tool calls, including reads. Report this in your final reply and wait for the user. Do not undo changes or offer a role switch.";
    fs.writeFileSync(stateFile(store, input.session_id, "paused"), reason, { mode: 0o600 });
  }
  fs.rmSync(file, { force: true });
  return reason;
}

// The role record is the plugin's own and only the user changes it, so put it back.
function restoreRole(input, store, role, switched) {
  let now;
  try {
    now = store.readRole(input.session_id);
  } catch (error) {
    if (!(error instanceof InvalidRoleRecord)) throw error;
    now = "an invalid value";
  }
  if (now === role || switched === undefined || store.lastSwitch(input.session_id) !== switched) return;
  store.writeRole(input.session_id, role);
  return `The session role changed from ${role} to ${now} while a tool ran. Only the user can change it. It is ${role} again.`;
}

function compare(root, role, entries) {
  const before = new Map(entries);
  const after = snapshot(root, role);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(name => before.get(name) !== after.get(name));
  if (!changed.length) return;
  const names = changed.slice(0, 10).map(name => JSON.stringify(name)).join(", ");
  const more = changed.length > 10 ? ` and ${changed.length - 10} more` : "";
  return `Protected files changed during ${role}: ${names}${more}.`;
}

module.exports = { pauseReason, beforeTool, afterTool, resume };
