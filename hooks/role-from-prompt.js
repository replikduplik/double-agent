// UserPromptSubmit: a message that starts with "idea:" or "build:" switches the role. Also gives
// the agent its instructions after the user switched with the button above the prompt.
// If this fails, the message still goes through with a warning: the guard keeps enforcing the
// areas, and a blocked prompt would leave the user unable even to ask for help.
const fs = require("node:fs");
const path = require("node:path");

try {
  const store = require("./role-store.js");
  const { recordAcceptance, recordReply, expireAcceptance } = require("../core/acceptance.js");
  const { resume } = require("../core/change-check.js");
  const { roleText, skillDir } = require("../core/role-text.js");
  const { preparePromptRole, diagnosticContext } = require("../core/role-switch.js");
  const { usesLayout } = require("../core/guard.js");

  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  if (usesLayout(process.env.CLAUDE_PROJECT_DIR)) {
    if (isBackgroundPrompt(input)) return expireAcceptance(input, process.env.CLAUDE_PROJECT_DIR, store);
    resume(store, input.session_id);
    const { role, changed, prefix } = preparePromptRole(store, input);
    let guidance = recordReply(input, process.env.CLAUDE_PROJECT_DIR, store) ??
      recordAcceptance(input, process.env.CLAUDE_PROJECT_DIR, store) ?? (prefix?.diagnostic ? diagnosticContext(role) : "");
    // Desktop sends a generic message even after an offer naming specific files.
    if (/^commit (?:changes|the working tree changes with a sensible message)\.?$/i.test(input.prompt?.trim())) {
      const dir = skillDir(role);
      const rules = path.join(dir, role === "build" ? "commit.md" : "write.md");
      const scope = fs.readFileSync(path.join(dir, "..", "commit-scope.md"), "utf8");
      guidance = `Read ${rules.split(path.sep).join("/")} in a separate step before inspecting changes. Apply the following rules to this commit.\n\n${scope}`;
    }
    if (changed && store.readRole(input.session_id) === role) {
      const how = prefix?.role
        ? `with the "${prefix.word}:" prefix; the rest of the message is their request`
        : "with the button above the prompt";
      // The slash command loads the instructions by itself; the prefix and the button have to add them.
      const instructions = [`The user switched roles ${how}.`, roleText(role), guidance].filter(Boolean);
      reply(`double-agent: switched to the ${role} agent`, instructions.join("\n\n"));
    } else if (guidance) reply(undefined, guidance);
  }
} catch (err) {
  reply(
    `double-agent: the role could not be read or changed (${err.message}). The guard still applies.`,
    `double-agent could not read or change this session's role (${err.message}). Tell the user before anything else: a role they asked for may not be active, and writes outside the current role's area are still blocked.`,
  );
}

// Explore can report back through the prompt hook. A report is never a user choice.
function isBackgroundPrompt(input) {
  const text = input.prompt?.trim() ?? "";
  return !text || input.isMeta === true || text.startsWith("<system-reminder>") ||
    text.startsWith("<task-notification>") || text.startsWith("[Subagent hand-back]") ||
    /^(?:Another Claude session sent a message:\s*)?<agent-message[\s>]/.test(text);
}

function reply(systemMessage, additionalContext) {
  console.log(JSON.stringify({ systemMessage, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }));
}
