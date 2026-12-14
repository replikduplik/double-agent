// SessionStart: gives Claude its role and where the project stands, and warns when status.md needs care.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { dropOldFiles, readRole, takeSavedRole, writeRole } = require("./role-store.js");
const { roleText } = require("./role-text.js");

const MAX_STATUS_LINES = 30;
const MAX_FILES = 10;
const LINKED_FOLDERS = ["project", "docs/plans", "docs/reports", "docs/questions"];

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const root = process.env.CLAUDE_PROJECT_DIR;
const statusFile = path.join(root, "project", "status.md");

if (fs.existsSync(statusFile)) {
  dropOldFiles();
  const status = fs.readFileSync(statusFile, "utf8");
  const unfinished = inProgress(status);

  // The desktop app reports /clear as "startup", so every new session counts. Without unfinished
  // work the saved role is out of date.
  const isNewSession = input.source === "startup" || input.source === "clear";
  const savedRole = isNewSession ? takeSavedRole() : undefined;
  const goesOn = unfinished !== "" && savedRole === "idea";
  if (goesOn) writeRole(input.session_id, savedRole);

  const context = [roleText(readRole(input.session_id))];
  const notices = [];
  if (goesOn) {
    context.push("This session starts in the idea role, not in build, because the user saved unfinished work in it.");
    notices.push("continuing as the idea agent");
  }

  for (const [kind, folder] of [["brief", "project/briefs/"], ["question", "docs/questions/"]]) {
    const items = openItems(status).filter(({ file }) => file.startsWith(folder));
    if (items.length === 0) continue;
    context.push(`Open ${kind}s:\n${items.map(({ title, file }) => `- ${title}: ${file}`).join("\n")}`);
    notices.push(`${items.length} open ${kind}(s): ${items.map(({ title }) => title).join(", ")}`);
  }

  const pages = wikiPages();
  if (pages.length > 0) context.push(`Wiki pages, how the product works today:\n${pages.join("\n")}`);

  if (unfinished && input.source !== "compact") {
    context.push(
      `Left unfinished by an earlier session. Tell the user before the first task and offer to go on. Remove a line from project/status.md once its brief is written or its work is committed:\n${unfinished}`,
    );
    notices.push("unfinished work was saved");
  }

  // After compaction the session already knows the rest.
  if (input.source !== "compact") {
    const commits = git("log", "-5", "--format=%h %s");
    if (commits) context.push(`Latest commits:\n${commits}`);

    // A resumed session knows its own changes.
    const files = input.source === "resume" ? [] : uncommittedFiles();
    if (files.length > 0) {
      const more = files.length > MAX_FILES ? `\n- and ${files.length - MAX_FILES} more` : "";
      context.push(
        `Uncommitted files, perhaps unfinished work of an earlier session. Mention them to the user before the first task, and keep them out of commits they do not belong to:\n${files.slice(0, MAX_FILES).map((file) => `- ${file}`).join("\n")}${more}`,
      );
    }

    const problems = [...staleStatus(), ...longStatus(status), ...brokenLinks()];
    if (problems.length > 0) {
      context.push(`Tell the user about these before the first task:\n${problems.map((p) => `- ${p}`).join("\n")}`);
      notices.push(...problems);
    }
  }

  const output = {
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context.join("\n\n") },
  };
  if (notices.length > 0 && input.source !== "compact") {
    output.systemMessage = notices.map((n) => `double-agent: ${n}`).join("\n");
  }
  console.log(JSON.stringify(output));
}

// Lines such as "- [ ] [Title](briefs/file.md)"; links in status.md are relative to project/.
function openItems(status) {
  return [...status.matchAll(/^\s*- \[ \] \[([^\]]+)\]\(([^)\s]+\.md)\)/gm)].map(([, title, link]) => ({
    title,
    file: path.posix.join("project", link),
  }));
}

// What the "Save progress" button above the prompt had written down (register.tsx).
function inProgress(status) {
  return (/^## In progress[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(status)?.[1] ?? "").trim();
}

function uncommittedFiles() {
  return git("-c", "core.quotePath=false", "status", "--porcelain")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.trim().replace(/^\S+\s+/, ""));
}

// Read from the files themselves, so there is no index that could go stale.
function wikiPages() {
  return markdownFiles(path.join(root, "project", "wiki"))
    .sort()
    .map((file) => {
      const title = /^# (.+)$/m.exec(fs.readFileSync(file, "utf8"))?.[1] ?? path.basename(file, ".md");
      return `- ${title}: ${path.relative(root, file)}`;
    });
}

// Returns "" outside a git repository or before the first commit.
function git(...args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

// Work committed after status.md was last committed; changes to project/ itself do not count.
// Neither do commits that name their brief: status.md was brought up to date for them, and it may
// still show no change, as when a brief was listed and closed between two commits.
function staleStatus() {
  const last = git("log", "-1", "--format=%H", "--", "project/status.md");
  if (!last) return [];
  const behind = Number(
    git("rev-list", "--count", "--no-merges", "--invert-grep", "--grep=^Brief: ", `${last}..HEAD`, "--", ".", ":(exclude)project"),
  );
  return behind > 0 ? [`project/status.md is ${behind} commit(s) behind`] : [];
}

function longStatus(text) {
  const lines = text.trimEnd().split("\n").length;
  return lines > MAX_STATUS_LINES
    ? [`project/status.md has ${lines} lines, the limit is ${MAX_STATUS_LINES}`]
    : [];
}

function brokenLinks() {
  const broken = [];
  for (const file of LINKED_FOLDERS.flatMap((folder) => markdownFiles(path.join(root, folder)))) {
    for (const [, link] of fs.readFileSync(file, "utf8").matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(link)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(file), decodeURI(link)))) {
        broken.push(`${path.relative(root, file)} links to a missing file: ${link}`);
      }
    }
  }
  return broken.length > 5 ? [...broken.slice(0, 5), `${broken.length - 5} more broken links`] : broken;
}

function markdownFiles(folder) {
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder, { recursive: true })
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(folder, name));
}
