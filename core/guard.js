// The write areas of the two roles. Each tool finds the files a call writes; this decides.
const fs = require("node:fs");
const path = require("node:path");
const { ParseError } = require("./shell.js");
const { writeTargets } = require("./write-targets.js");

// The files a shell command writes, or the reason it is blocked when it cannot be read.
function shellTargets(command, cwd, root, variables = {}) {
  try {
    return { targets: writeTargets(command, cwd, { CLAUDE_PROJECT_DIR: root, ...variables }) };
  } catch (err) {
    if (!(err instanceof ParseError)) throw err;
    return { reason: `The command could not be read (${err.message}). Split it into simpler commands.` };
  }
}

// Returns why the role may not write one of the targets, or null.
function findViolation({ role, targets, root, rolesDir, sessionsDir }) {
  const roles = realPath(rolesDir);
  const sessions = sessionsDir && realPath(sessionsDir);
  for (const target of targets) {
    const file = realPath(target);
    // The transcript can supply a role choice. Protect its directory and
    // ancestors even when the target is outside the project.
    if (sessions && (contains(sessions, file) || contains(file, sessions))) {
      return "Codex session records are read-only for both roles.";
    }
    if (file === roles || file.startsWith(roles + path.sep)) {
      return "Only the user can change the role.";
    }
    const relative = path.relative(root, file);
    if (relative.startsWith("..") || path.isAbsolute(relative)) continue; // outside the project
    const name = relative || "the project folder";

    // macOS and Windows ignore case in paths: "Project/x" is the same file as "project/x".
    const lower = relative.toLowerCase();
    const inIdeaArea = lower === "project" || lower.startsWith(`project${path.sep}`);
    // Facts that change with the code: where the project stands and how the product works.
    const wiki = path.join("project", "wiki");
    const isShared = lower === path.join("project", "status.md") || lower === wiki || lower.startsWith(wiki + path.sep);
    const rule = "Do not try another way to write it. Only the user can change the role.";

    if (role === "idea" && !inIdeaArea) {
      return `The idea agent only writes under project/. "${name}" belongs to the build agent: describe the work in project/briefs/ instead. ${rule}`;
    }
    // The project folder itself contains project/, so moving or deleting it counts too.
    if (role === "build" && (relative === "" || (inIdeaArea && !isShared))) {
      return `The build agent cannot write "${name}". Under project/ it may only update status.md and wiki/: put open decisions in docs/questions/ instead. ${rule}`;
    }
  }
  return null;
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

module.exports = { findViolation, realPath, shellTargets, usesLayout };
