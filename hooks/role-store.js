// Where a session's role is kept: one small file per session, outside the project.
const fs = require("node:fs");
const path = require("node:path");

const ROLES = ["idea", "build"];

function roleFile(sessionId) {
  const dataDir = process.env.CLAUDE_PLUGIN_DATA;
  if (!dataDir) throw new Error("CLAUDE_PLUGIN_DATA is not set");
  if (!/^[\w-]+$/.test(sessionId ?? "")) throw new Error("invalid session_id");
  return path.join(dataDir, "roles", sessionId);
}

function writeRole(sessionId, role) {
  if (!ROLES.includes(role)) throw new Error(`unknown role: ${role}`);
  const file = roleFile(sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, role);
}

// A session that never chose a role is a build session. isNew: the button above the prompt
// (register.tsx) changed the role and the agent has not been given its instructions yet.
function readRecord(sessionId) {
  let text;
  try {
    text = fs.readFileSync(roleFile(sessionId), "utf8").trim();
  } catch (err) {
    if (err.code === "ENOENT") return { role: "build", isNew: false };
    throw err;
  }
  const [role, mark] = text.split(" ");
  if (!ROLES.includes(role)) throw new Error(`unknown role: ${role}`);
  return { role, isNew: mark === "new" };
}

function readRole(sessionId) {
  return readRecord(sessionId).role;
}

// Sessions are not told when they end for good, so old role files are dropped by age.
function dropOldRoles(maxAgeDays = 90) {
  const folder = path.dirname(roleFile("any"));
  if (!fs.existsSync(folder)) return;
  const oldest = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(folder)) {
    const file = path.join(folder, name);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat && stat.mtimeMs < oldest) fs.rmSync(file, { force: true });
  }
}

module.exports = { dropOldRoles, readRecord, readRole, writeRole };
