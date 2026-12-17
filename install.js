#!/usr/bin/env node
// Installs double-agent into the project in the current folder, for Claude Code, Codex or both.
// The user runs it in their own terminal: it asks which tools, so an agent cannot pick for them,
// and it updates the Codex copy, which the guard does not let an agent change.
// Usage, in the project: pnpm dlx github:replikduplik/double-agent, npx --allow-git=root github:replikduplik/double-agent
// or node /path/to/double-agent/install.js
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");

const PLUGIN_DIR = __dirname;
// Named the way it was started, so "run this again" can be copied as it is.
const DLX = `${(process.env.npm_config_user_agent ?? "").startsWith("npm/") ? "npx --allow-git=root" : "pnpm dlx"} github:replikduplik/double-agent`;
// Run through pnpm dlx or npx, this file sits in a package cache that is deleted later.
const FROM_PACKAGE = PLUGIN_DIR.split(path.sep).includes("node_modules");
const SELF = FROM_PACKAGE ? DLX : `node "${path.join(PLUGIN_DIR, "install.js")}"`;
const COPY = ["core", "codex", "skills"];
// Also embedded in JSON as part of a shell command, so always use forward slashes.
const TARGET = ".codex/double-agent";
const AGENTS_LINE = "Read CLAUDE.md before anything else; it holds this project's instructions.";
// Where the Codex desktop app keeps its CLI, for users who have no `codex` on their PATH.
const BUNDLED_CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";

// The folder Codex's hooks start from: they find the copy through `git rev-parse --show-toplevel`.
function gitRoot(cwd) {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  return r.status === 0 ? fs.realpathSync(r.stdout.trim()) : null;
}

// Adds the template's entries to the hooks Codex already has; an entry already there is kept once.
function mergeHooks(existing, template) {
  const merged = { ...existing, hooks: { ...(existing.hooks ?? {}) } };
  for (const [event, entries] of Object.entries(template.hooks)) {
    const list = [...(merged.hooks[event] ?? [])];
    for (const entry of entries) {
      const command = entry.hooks[0].command;
      if (!list.some((e) => (e.hooks ?? []).some((h) => h.command === command))) list.push(entry);
    }
    merged.hooks[event] = list;
  }
  return merged;
}

// Codex reads AGENTS.md, not CLAUDE.md: the line points it there.
function withAgentsLine(text) {
  if (text === null) return AGENTS_LINE + "\n";
  if (text.split(/\r?\n/).some((line) => line.trim() === AGENTS_LINE)) return text;
  return AGENTS_LINE + "\n\n" + text;
}

function readOrNull(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

// Copies the rules into the project, writes the hooks and the AGENTS.md line.
// Returns the written paths, relative to the root, and those that .gitignore leaves out.
function installCodex(root, pluginDir = PLUGIN_DIR) {
  const hooksFile = path.join(root, ".codex", "hooks.json");
  const oldHooks = readOrNull(hooksFile);
  let existing = {};
  if (oldHooks !== null) {
    try {
      existing = JSON.parse(oldHooks);
    } catch {
      throw new Error(`.codex/hooks.json is not valid JSON. Fix or remove it, then run this again.`);
    }
  }
  const template = JSON.parse(fs.readFileSync(path.join(pluginDir, "codex", "hooks.template.json"), "utf8").replaceAll("{{plugin}}", TARGET));

  const target = path.join(root, TARGET);
  fs.rmSync(target, { recursive: true, force: true });
  for (const dir of COPY) {
    fs.cpSync(path.join(pluginDir, dir), path.join(target, dir), { recursive: true, filter: (src) => path.basename(src) !== ".DS_Store" });
  }
  fs.writeFileSync(hooksFile, JSON.stringify(mergeHooks(existing, template), null, 2) + "\n");

  const agentsFile = path.join(root, "AGENTS.md");
  const agents = readOrNull(agentsFile);
  const newAgents = withAgentsLine(agents);
  if (newAgents !== agents) fs.writeFileSync(agentsFile, newAgents);

  const written = [path.join(".codex", "hooks.json"), "AGENTS.md", ...listFiles(target).map((f) => path.relative(root, f))];
  return { written, ignored: ignoredFiles(root, written), hooksChanged: oldHooks !== fs.readFileSync(hooksFile, "utf8") };
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full) : [full];
  });
}

// A `build/` line in .gitignore, for example, leaves out skills/build/.
function ignoredFiles(root, files) {
  const input = files.map((file) => file.split(path.sep).join("/")).join("\0") + "\0";
  const r = spawnSync("git", ["check-ignore", "--stdin", "-z"], { cwd: root, input, encoding: "utf8" });
  return r.stdout.split("\0").filter(Boolean).map((file) => path.normalize(file));
}

function findCodex() {
  const r = spawnSync("sh", ["-c", "command -v codex"], { encoding: "utf8" });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  return fs.existsSync(BUNDLED_CODEX) ? BUNDLED_CODEX : null;
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("Run this in your own terminal, in your project: it asks which tools to install.\n");
    console.error(`  ${SELF}`);
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const root = gitRoot(process.cwd());
    if (!root) return fail("This folder is not in a git repository. Codex finds the hooks through git; run `git init` first.");
    if (root === fs.realpathSync(PLUGIN_DIR)) return fail("This is the double-agent repository itself. Run it in your project.");
    console.log(`Project: ${root}\n`);

    const choice = (await rl.question("Which tools do you use here?\n  1) Claude Code\n  2) Codex\n  3) Both\nChoose 1, 2 or 3: ")).trim();
    if (!["1", "2", "3"].includes(choice)) return fail("Nothing installed.");
    console.log();

    if (choice !== "1") {
      const { written, ignored, hooksChanged } = installCodex(root);
      console.log(`Codex: copied the rules to ${TARGET}/, wrote .codex/hooks.json and AGENTS.md (${written.length} files).`);
      if (ignored.length > 0) {
        console.log("\n.gitignore leaves out these files, which everyone who clones the project needs:");
        for (const f of ignored) console.log(`  ${f}`);
        console.log("Add them with `git add -f` when you commit.");
      }
      if (hooksChanged) await trust(rl, root);
      else console.log("The hooks did not change, so Codex will not ask to trust them again.");
    }
    // An update of a project that is set up needs no setup chat.
    const setUp = fs.existsSync(path.join(root, "project", "status.md"));
    if (choice !== "2") {
      console.log(`\nClaude Code: ${FROM_PACKAGE ? "install the plugin for this project" : "start it in this folder with the plugin"}${setUp ? "" : ", then write /double-agent:setup in Claude Code"}:\n`);
      if (FROM_PACKAGE) console.log("  claude plugin install double-agent --marketplace replikduplik/double-agent --scope project\n\n  Install it in the project, not for your whole account: a global install runs its hooks in every project.");
      else console.log(`  claude --plugin-dir "${PLUGIN_DIR}"`);
    }
    if (setUp) {
      console.log("\nThe project is already set up, so nothing else is needed.");
      return;
    }
    if (choice !== "1") {
      console.log("\nCodex: in this folder, write in a chat:\n");
      console.log(`  Follow ${path.join(TARGET, "skills", "setup", "SKILL.md")}`);
    }
    console.log("\nIf setup is already waiting in a chat, just say it is done there. Setup goes on with project/status.md and CLAUDE.md.");
  } finally {
    rl.close();
  }
}

// Codex runs the hooks only after the user trusts them. This opens Codex so they can; it never writes the trust itself.
async function trust(rl, root) {
  const codex = findCodex();
  console.log("\nCodex runs the hooks only after you trust them, on the screen Codex shows when it starts here.");
  if (!codex) {
    console.log("Codex was not found. Start `codex` in this folder and pick the option that trusts the hooks.");
    return;
  }
  const answer = (await rl.question("Open Codex now? Quit it once you have trusted them. [Y/n] ")).trim().toLowerCase();
  if (answer !== "" && answer !== "y" && answer !== "yes") {
    console.log(`Later, start it in this folder:\n\n  "${codex}"`);
    return;
  }
  rl.pause();
  spawnSync(codex, [], { cwd: root, stdio: "inherit" });
  rl.resume();
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    // Ctrl+C or Ctrl+D at a question closes the input: stop quietly.
    if (err.code !== "ABORT_ERR") throw err;
    console.error("\nNothing more installed.");
    process.exitCode = 1;
  });
}

module.exports = { installCodex, mergeHooks, withAgentsLine, gitRoot, AGENTS_LINE };
