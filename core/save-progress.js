const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { saveProgressText } = require("./role-text.js");

// The same verified reply stays visible before every subsequent tool call.
// Claim it once, even if another session has already taken the saved role.
function saveProgress(roles, session, callId) {
  try {
    const instructions = saveProgressText();
    if (callId) {
      const key = createHash("sha256").update(JSON.stringify([session, callId])).digest("hex");
      fs.mkdirSync(roles.rolesDir(), { recursive: true });
      try {
        fs.writeFileSync(roles.sessionFile("roles", "progress-" + key), "", { flag: "wx" });
      } catch (error) {
        if (error.code === "EEXIST") return;
        throw error;
      }
    }
    const saved = roles.saveRole(session);
    return `double-agent: save progress in the ${saved} role.\n\n${instructions}`;
  } catch (error) {
    return `double-agent: save failed (${error.message}). Report the failure and stop without changing files.`;
  }
}

module.exports = { saveProgress };
