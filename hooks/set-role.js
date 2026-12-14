// UserPromptExpansion: the user typed /double-agent:idea or /double-agent:build.
const fs = require("node:fs");
const { writeRole } = require("./role-store.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const role = String(input.command_name).replace(/^double-agent:/, "");
writeRole(input.session_id, role);
console.log(`double-agent: this session now has the ${role} role.`);
