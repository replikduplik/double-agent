// PreToolUse: stops a commit once when it changes code for a brief but no wiki page. Whether the
// product now behaves differently is for Claude to judge, so the second try goes through.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { sessionFile } = require("./role-store.js");
const { ParseError, splitCommand, tokenize } = require("../core/shell.js");

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const root = process.env.CLAUDE_PROJECT_DIR;
const { command } = input.tool_input;
const brief = /\bBrief: (\d{4}-\d{2}-\d{2}-[\w-]+)/.exec(command)?.[1];

if (brief && fs.existsSync(path.join(root, "project", "status.md")) && forgetsWiki() && firstTime()) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          `double-agent: this commit changes code for ${brief} but no page under project/wiki/. ` +
          "If the product now behaves differently, update the page of that topic, or add one, and include it. " +
          "If not, run the same commit again; it will go through.",
      },
    }),
  );
}

function forgetsWiki() {
  const calls = gitCalls();
  if (!calls.some((call) => call.name === "commit")) return false;
  // A project/ folder outside git never shows up in a commit.
  if (git("check-ignore", "project/status.md").length > 0) return false;

  const stagesMore = calls.some(
    ({ name, args }) => name === "add" || (name === "commit" && args.some((arg) => /^(-[a-z]*a[a-z]*|--all)$/.test(arg))),
  );
  const staged = git("diff", "--cached", "--name-only");
  const files = stagesMore ? [...staged, ...git("diff", "--name-only"), ...git("ls-files", "--others", "--exclude-standard")] : staged;
  const isCode = (file) => !/^(project|docs)\//.test(file) && !file.endsWith(".md");
  return files.some(isCode) && !files.some((file) => file.startsWith("project/wiki/"));
}

// The git commands in the line, such as { name: "commit", args: ["-m", "…"] }.
function gitCalls() {
  let segments;
  try {
    segments = tokenize(command);
  } catch (err) {
    if (err instanceof ParseError) return []; // guard-area.js reports it
    throw err;
  }
  return segments.flatMap((words) => {
    const parts = splitCommand(words);
    if (!parts || path.basename(parts.cmd.text) !== "git") return [];
    const args = parts.args.map((word) => word.text);
    const at = args.findIndex((arg) => arg === "commit" || arg === "add");
    return at === -1 ? [] : [{ name: args[at], args: args.slice(at + 1) }];
  });
}

function git(...args) {
  const result = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : [];
}

// Once per brief in a session.
function firstTime() {
  const file = sessionFile("reminders", input.session_id);
  const seen = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  if (seen.includes(brief)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${brief}\n`);
  return true;
}
