// Where a session's role is kept: one small file per session, outside the project. Each tool
// passes its own data folder, so the agent cannot reach the role through the project.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const ROLES = ["idea", "build"];
// What a role file may hold. hooks/register.tsx cannot import this file, so it repeats the
// pattern; a test checks that both say the same.
const ROLE_RECORD = /^(idea|build)(?: (new))?$/;

// The file name of a project's saved role. hooks/register.tsx writes it and repeats this
// expression; a test checks that both say the same.
const savedName = (projectDir) => encodeURIComponent(projectDir).slice(-200);

class InvalidRoleRecord extends Error {
  constructor() {
    super("Invalid role record. Writes are blocked. Ask the user to type idea: or build: to restore the role.");
  }
}

function roleStore({ dataDir, projectDir, savedKey = savedName(projectDir), dataDirName = "the data folder" }) {
  // One small file per session and kind, in the plugin's own data folder.
  function sessionFile(kind, sessionId) {
    if (!dataDir) throw new Error(`${dataDirName} is not set`);
    if (!/^[\w-]+$/.test(sessionId ?? "")) throw new Error("invalid session_id");
    return path.join(dataDir, kind, sessionId);
  }

  const roleFile = (sessionId) => sessionFile("roles", sessionId);
  const inProject = sessionId => createHash("sha256").update(JSON.stringify([fs.realpathSync(projectDir), sessionId])).digest("hex");
  const clarificationFile = sessionId => sessionFile("roles", "clarification-" + inProject(sessionId));
  const briefChoiceFile = sessionId => sessionFile("roles", "brief-" + inProject(sessionId));

  function writeRole(sessionId, role) {
    if (!ROLES.includes(role)) throw new Error(`unknown role: ${role}`);
    const file = roleFile(sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Leaving Idea ends an unfinished clarification and the check of a brief commit, even via a
    // slash command. Later commits would otherwise block every offer to switch back to Build.
    if (role === "build") for (const record of [clarificationFile, briefChoiceFile]) fs.rmSync(record(sessionId), { force: true });
    fs.writeFileSync(file, role);
    fs.writeFileSync(switchFile(sessionId), `${role} ${randomUUID()}`, { mode: 0o600 });
  }

  // Every switch by the user passes through writeRole and leaves a new mark here, except the
  // button, which is not shown while Claude works. A role that changes during a tool without a
  // new mark was changed by that tool.
  const switchFile = sessionId => sessionFile("roles", "switched-" + createHash("sha256").update(sessionId).digest("hex"));

  function lastSwitch(sessionId) {
    try {
      return fs.readFileSync(switchFile(sessionId), "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return "";
      throw err;
    }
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
    const match = ROLE_RECORD.exec(text);
    if (!match) throw new InvalidRoleRecord();
    const [, role, mark] = match;
    return { role, isNew: mark === "new" };
  }

  // Only an explicit prefix can replace invalid data in a prompt. Never
  // treat a filesystem failure or a malformed answer as permission to repair.
  function readForPrompt(sessionId, prefixRole) {
    try {
      return readRecord(sessionId);
    } catch (error) {
      if (!(error instanceof InvalidRoleRecord) || !ROLES.includes(prefixRole)) throw error;
      return { role: undefined, isNew: false };
    }
  }

  function readRole(sessionId) {
    return readRecord(sessionId).role;
  }

  // Same format as the Claude button, with a separate data directory per tool.
  const savedFile = () => path.join(dataDir, "saved", savedKey);

  function saveRole(sessionId) {
    const role = readRole(sessionId);
    const file = savedFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, role, { mode: 0o600 });
    return role;
  }

  // Only the first new session takes the role.
  function takeSavedRole() {
    const file = savedFile();
    try {
      const role = fs.readFileSync(file, "utf8").trim();
      fs.unlinkSync(file);
      return ROLES.includes(role) ? role : undefined;
    } catch (err) {
      if (err.code === "ENOENT") return undefined;
      throw err;
    }
  }

  // A session can resume at any age. Only temporary checks expire in roles/.
  function dropOldFiles(maxAgeDays = 90) {
    const oldest = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    for (const kind of ["roles", "reminders", "saved"]) {
      const folder = path.dirname(sessionFile(kind, "any"));
      if (!fs.existsSync(folder)) continue;
      for (const name of fs.readdirSync(folder)) {
        if (kind === "roles" && !/^(?:before|paused|progress|handover|acceptance|brief|clarification|switched)-[a-f0-9]{64}$/.test(name)) continue;
        const file = path.join(folder, name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat && stat.mtimeMs < oldest) fs.rmSync(file, { force: true });
      }
    }
  }

  return { briefChoiceFile, clarificationFile, dropOldFiles, lastSwitch, readForPrompt, readRecord, readRole, rolesDir: () => path.dirname(roleFile("any")), saveRole, sessionFile, takeSavedRole, writeRole };
}

module.exports = { InvalidRoleRecord, ROLE_RECORD, ROLES, roleStore, savedName };
