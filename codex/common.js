// What the Codex hooks share: the input, the project root and the role store.
// Codex runs project hooks with the session's folder as cwd and sets no project variable.
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { roleStore } = require("../core/role-store.js");

function readInput() {
  return JSON.parse(fs.readFileSync(0, "utf8"));
}

// The nearest folder at or above cwd that has project/status.md, or null.
function findRoot(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "project", "status.md"))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

// Roles live outside the project, in Codex's own folder, where the agent cannot write them
// without the user's approval and the guard blocks it anyway.
const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");

function store(root) {
  // Keep long project paths with the same suffix distinct without storing the path.
  const savedKey = createHash("sha256").update(fs.realpathSync(root)).digest("hex");
  return roleStore({ savedKey, dataDir: path.join(codexHome, "double-agent"), projectDir: root, dataDirName: "the Codex data folder" });
}

module.exports = { codexHome, findRoot, readInput, store };
