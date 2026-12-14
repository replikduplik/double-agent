// The instructions of a role, taken from its skill so they are written in one place.
const fs = require("node:fs");
const path = require("node:path");

function roleText(role) {
  const skill = fs.readFileSync(path.join(__dirname, "..", "skills", role, "SKILL.md"), "utf8");
  return skill.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

module.exports = { roleText };
