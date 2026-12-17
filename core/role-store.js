// Where a session's role is kept: one small file per session, outside the project. Each tool
// passes its own data folder, so the agent cannot reach the role through the project.
const fs = require("node:fs");
const path = require("node:path");

const ROLES = ["idea", "build"];

function roleStore({ dataDir, projectDir, dataDirName = "the data folder" }) {
  // One small file per session and kind, in the plugin's own data folder.
  function sessionFile(kind, sessionId) {
    if (!dataDir) throw new Error(`${dataDirName} is not set`);
    if (!/^[\w-]+$/.test(sessionId ?? "")) throw new Error("invalid session_id");
    return path.join(dataDir, kind, sessionId);
  }

  const roleFile = (sessionId) => sessionFile("roles", sessionId);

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

  // The role the user saved unfinished work in (register.tsx writes it), kept per project because
  // the next session has another id. It counts once, so reading it removes it.
  function takeSavedRole() {
    const name = encodeURIComponent(projectDir).slice(-200);
    const file = path.join(dataDir, "saved", name);
    try {
      const role = fs.readFileSync(file, "utf8").trim();
      fs.rmSync(file, { force: true });
      return ROLES.includes(role) ? role : undefined;
    } catch (err) {
      if (err.code === "ENOENT") return undefined;
      throw err;
    }
  }

  // Sessions are not told when they end for good, so old files are dropped by age.
  function dropOldFiles(maxAgeDays = 90) {
    const oldest = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    for (const kind of ["roles", "reminders", "saved"]) {
      const folder = path.dirname(sessionFile(kind, "any"));
      if (!fs.existsSync(folder)) continue;
      for (const name of fs.readdirSync(folder)) {
        const file = path.join(folder, name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat && stat.mtimeMs < oldest) fs.rmSync(file, { force: true });
      }
    }
  }

  return { dropOldFiles, readRecord, readRole, rolesDir: () => path.dirname(roleFile("any")), sessionFile, takeSavedRole, writeRole };
}

module.exports = { ROLES, roleStore };
