// The instructions of a role, taken from its skill so they are written in one place.
// A skill names its other files as ${CLAUDE_SKILL_DIR}/file.md, which Claude Code fills in when the
// skill is run as a command; the hooks fill it in here, so the path is right in both tools.
const fs = require("node:fs");
const path = require("node:path");

function roleText(role) {
  const dir = skillDir(role);
  const skill = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
  return skill
    .replaceAll("\r\n", "\n")
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replaceAll("${CLAUDE_SKILL_DIR}/", () => dir + path.sep)
    .trim();
}

function skillDir(role) {
  return path.join(__dirname, "..", "skills", role);
}

module.exports = { roleText, skillDir };
