// Stops a commit once when it changes code for a brief but no wiki page. Whether the product now
// behaves differently is for the agent to judge, so the second try goes through.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { ParseError, splitCommand, tokenize } = require("./shell.js");

// The reason to give the agent, or null to let the command run. sessionFile comes from the tool's role store.
// cwd is where the command runs, for the paths a commit names.
function wikiReminder({ command, root, cwd = root, sessionId, sessionFile }) {
  const brief = /\bBrief: (\d{4}-\d{2}-\d{2}-[\w-]+)/.exec(command)?.[1];
  if (!brief || !fs.existsSync(path.join(root, "project", "status.md"))) return null;
  if (!forgetsWiki(command, root, cwd) || !firstTime(sessionFile("reminders", sessionId), brief)) return null;
  return (
    `this commit changes code for ${brief} but no page under project/wiki/. ` +
    "If the product now behaves differently, update the page of that topic, or add one, and include it. " +
    "If not, run the same commit again; it will go through."
  );
}

function forgetsWiki(command, root, cwd) {
  const calls = gitCalls(command);
  if (!calls.some((call) => call.name === "commit")) return false;
  // A project/ folder outside git never shows up in a commit.
  if (git(root, "check-ignore", "project/status.md").length > 0) return false;

  const stagesMore = calls.some(
    ({ name, args }) => name === "add" || (name === "commit" && args.some((arg) => /^(-[a-z]*a[a-z]*|--all)$/.test(arg))),
  );
  // Paths relative to the project, which may be a subfolder of the repository.
  const staged = git(root, "diff", "--cached", "--name-only", "--relative");
  const files = stagesMore ? [...staged, ...git(root, "diff", "--name-only", "--relative"), ...git(root, "ls-files", "--others", "--exclude-standard")] : staged;
  // `git commit -- todo.js` commits the named files as they are, staged or not. They are named from cwd.
  const named = calls.filter((call) => call.name === "commit").flatMap((call) => commitPaths(call.args)).map((file) => path.relative(fs.realpathSync(root), path.resolve(fs.realpathSync(cwd), file)));
  if (named.length > 0) files.push(...git(root, "diff", "--name-only", "--relative", "--", ...named));
  const isCode = (file) => !/^(project|docs)\//.test(file) && !file.endsWith(".md");
  return files.some(isCode) && !files.some((file) => file.startsWith("project/wiki/"));
}

// Options of git commit that take the next word as their value.
const VALUE_OPTIONS = new Set(["-m", "-F", "-C", "-c", "-t", "--message", "--file", "--author", "--date", "--template", "--reuse-message", "--reedit-message", "--fixup", "--squash", "--cleanup", "--trailer"]);

// The paths a commit names: everything after `--`, and words that are not options or their values.
function commitPaths(args) {
  const paths = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--") return [...paths, ...args.slice(i + 1)];
    if (VALUE_OPTIONS.has(args[i])) i++;
    else if (!args[i].startsWith("-")) paths.push(args[i]);
  }
  return paths;
}

// The git commands in the line, such as { name: "commit", args: ["-m", "…"] }.
function gitCalls(command) {
  let segments;
  try {
    segments = tokenize(command);
  } catch (err) {
    if (err instanceof ParseError) return []; // the guard reports it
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

function git(root, ...args) {
  const result = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : [];
}

// Once per brief in a session.
function firstTime(file, brief) {
  const seen = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  if (seen.includes(brief)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${brief}\n`);
  return true;
}

module.exports = { wikiReminder };
