// UserPromptSubmit: a message that starts with "idea:" or "build:" switches the role. Also gives
// the agent its instructions after the user switched with the button above the prompt.
const fs = require("node:fs");
const path = require("node:path");
const { readRecord, writeRole } = require("./role-store.js");
const { roleText } = require("./role-text.js");

// Only the very start of the message counts, so a question about the roles never switches them.
const PREFIXES = { idea: "idea", build: "build" };

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const word = /^\s*(\p{L}+):/u.exec(input.prompt)?.[1].toLowerCase();
const prefixRole = Object.hasOwn(PREFIXES, word) ? PREFIXES[word] : undefined;
const usesLayout = fs.existsSync(path.join(process.env.CLAUDE_PROJECT_DIR, "project", "status.md"));

if (usesLayout) {
  const current = readRecord(input.session_id);
  const role = prefixRole ?? current.role;
  if (role !== current.role || current.isNew) {
    writeRole(input.session_id, role);
    const how = prefixRole
      ? `with the "${word}:" prefix; the rest of the message is their request`
      : "with the button above the prompt";
    // The slash command loads the instructions by itself; the prefix and the button have to add them.
    console.log(
      JSON.stringify({
        systemMessage: `double-agent: switched to the ${role} agent`,
        hookSpecificOutput: {
          hookEventName: "UserPromptSubmit",
          additionalContext: `The user switched roles ${how}.\n\n${roleText(role)}`,
        },
      }),
    );
  }
}
