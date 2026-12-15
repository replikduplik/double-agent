// The role store of Claude Code: roles live in the plugin's data folder.
const { roleStore } = require("../core/role-store.js");

module.exports = roleStore({
  dataDir: process.env.CLAUDE_PLUGIN_DATA,
  projectDir: process.env.CLAUDE_PROJECT_DIR,
  dataDirName: "CLAUDE_PLUGIN_DATA",
});
