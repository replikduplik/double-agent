// The write areas of the two roles. Each tool finds the files a call writes; this decides.
const fs = require("node:fs");
const path = require("node:path");
const { ParseError } = require("./shell.js");
const { writeTargets } = require("./write-targets.js");

// The agent can usually name the files itself, so the user is asked only when it cannot.
const REWRITE_ADVICE = "Rewrite it with explicit file paths, in the command itself and not in a script, " +
  "so the guard can check them. Ask the user only if you do not know which files are meant.";

// The files a shell command writes, or the reason it is blocked when it cannot be read.
function shellTargets(command, cwd, root, variables = {}) {
  try {
    return { targets: writeTargets(command, cwd, { CLAUDE_PROJECT_DIR: root, ...variables }) };
  } catch (err) {
    if (!(err instanceof ParseError)) throw err;
    return { reason: `The command could not be read (${err.message}). ${err.advice ?? REWRITE_ADVICE}` };
  }
}

// Returns why the role may not write one of the targets, or null.
function findViolation({ role, targets, root, rolesDir, sessionsDir }) {
  const roles = realPath(rolesDir);
  const saved = realPath(path.join(rolesDir, "..", "saved"));
  const sessions = sessionsDir && realPath(sessionsDir);
  for (const target of targets) {
    const file = realPath(target);
    // The transcript can supply a role choice. Protect its directory and
    // ancestors even when the target is outside the project.
    if (sessions && (contains(sessions, file) || contains(file, sessions))) {
      return "Codex session records are read-only for both roles.";
    }
    if (contains(roles, file) || contains(file, roles) || contains(saved, file) || contains(file, saved)) {
      return "Only the user can change the role.";
    }
    const relative = path.relative(root, file);
    if (!contains(root, file)) continue;
    const name = relative || "the project folder";

    if (!protectedPath(role, relative)) continue;
    const rule = "Do not try another way to write it. Only the user can change the role.";

    if (role === "idea") {
      return `The idea agent only writes under project/. "${name}" belongs to the build agent: describe the work in project/briefs/ instead. ${rule}`;
    }
    return `The build agent cannot write "${name}". Under project/ it may only update status.md and wiki/: put open decisions in docs/questions/ instead. ${rule}`;
  }
  return null;
}

function protectedPath(role, relative) {
  if (!relative) return true;
  const lower = relative.toLowerCase();
  const project = lower === "project" || lower.startsWith("project" + path.sep);
  if (role === "idea") return !project;
  const wiki = path.join("project", "wiki");
  return project && lower !== path.join("project", "status.md") && lower !== wiki && !lower.startsWith(wiki + path.sep);
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

// Resolves symlinks even when the last parts of the path do not exist yet.
function realPath(p) {
  try {
    return fs.realpathSync(p);
  } catch (err) {
    if ((err.code !== "ENOENT" && err.code !== "ENOTDIR") || path.dirname(p) === p) throw err;
    return path.join(realPath(path.dirname(p)), path.basename(p));
  }
}

const usesLayout = (root) => fs.existsSync(path.join(root, "project", "status.md"));

module.exports = { findViolation, protectedPath, realPath, shellTargets, usesLayout };
