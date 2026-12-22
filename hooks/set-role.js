// UserPromptExpansion: the user typed /double-agent:idea or /double-agent:build.
const fs = require("node:fs");
const store = require("./role-store.js");
const { resume } = require("../core/change-check.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const role = String(input.command_name).replace(/^double-agent:/, "");
store.writeRole(input.session_id, role);
// The command is the user's reply, so it also ends a pause.
resume(store, input.session_id);
console.log(`double-agent: this session now has the ${role} role.`);
