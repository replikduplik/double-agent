// Each hook sees only its own session. Match the two app events by project and
// both thread ids, without saving the question, prompt or transcript.
const { createHash } = require("node:crypto");
const fs = require("node:fs");

function marker(roles, root, source, destination) {
  const key = createHash("sha256").update(JSON.stringify([root, source, destination])).digest("hex");
  return roles.sessionFile("roles", "handover-" + key);
}

function applyAction(action, roles, root, session) {
  if (!action) return;
  if (action.role) return action.role;
  if (action.created) {
    if (roles.readRole(session) !== "build") return;
    const file = marker(roles, root, session, action.created);
    fs.mkdirSync(roles.rolesDir(), { recursive: true });
    try {
      fs.writeFileSync(file, "", { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    return;
  }
  // Never override a later explicit switch, even on a replay of either event.
  if (!action.source || fs.existsSync(roles.sessionFile("roles", session))) return;
  const file = marker(roles, root, action.source, session);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (stat && Date.now() - stat.mtimeMs < 120000) return "idea";
}

module.exports = { applyAction };
