// What a new session hears: its role, where the project stands, and what in status.md needs care.
// Returns the context for the agent and short notices for the user; each tool prints them its own way.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { roleText } = require("./role-text.js");
const { openItems } = require("./status.js");
const { InvalidRoleRecord } = require("./role-store.js");

const MAX_STATUS_LINES = 30;
const MAX_FILES = 10;
// Claude Code replaces hook output above 10,000 characters with its first 2,000, so a longer
// text would cost the session most of its role and all of the project's state.
const MAX_CONTEXT = 9500;
const LINKED_FOLDERS = ["project", "docs/plans", "docs/reports", "docs/questions"];

// A project file that cannot be read must not cost the session its role.
function sessionContext(options) {
  try {
    const result = projectContext(options);
    return result && { ...result, context: fitted(result.context) };
  } catch (error) {
    const problem = `double-agent could not read the state of this project (${error.code ?? error.message}). Tell the user before the first task. Read project/status.md yourself if you can.`;
    return { context: [roleText(options.store.readRole(options.sessionId)), problem], notices: [problem] };
  }
}

// Shortens the longest list, never the role, until everything fits.
function fitted([role, ...parts]) {
  const cut = "\n(Shortened. Read the rest in the project.)";
  const size = () => [role, ...parts].join("\n\n").length;
  while (size() > MAX_CONTEXT) {
    const longest = parts.reduce((best, part, i) => (part.length > parts[best].length ? i : best), 0);
    const lines = (parts[longest] ?? "").replace(cut, "").split("\n");
    if (lines.length < 2) break;
    parts[longest] = lines.slice(0, -Math.ceil(lines.length / 10)).join("\n") + cut;
  }
  return [role, ...parts];
}

// Returns null in a project without the layout. store: a role store (role-store.js).
function projectContext({ root, source, sessionId, store }) {
  const { dropOldFiles, readRole, takeSavedRole, writeRole } = store;
  const statusFile = path.join(root, "project", "status.md");
  if (!fs.existsSync(statusFile)) return null;

  dropOldFiles();
  let current;
  try {
    current = readRole(sessionId);
  } catch (error) {
    if (!(error instanceof InvalidRoleRecord)) throw error;
    return { context: [error.message], notices: [error.message] };
  }
  const status = fs.readFileSync(statusFile, "utf8").replaceAll("\r\n", "\n");
  const unfinished = inProgress(status);

  // The desktop app reports /clear as "startup", so every new session counts. Without unfinished
  // work the saved role is out of date.
  const isNewSession = source === "startup" || source === "clear";
  const savedRole = isNewSession ? takeSavedRole() : undefined;
  const goesOn = unfinished !== "" && savedRole === "idea";
  if (goesOn) writeRole(sessionId, savedRole);

  const context = [roleText(goesOn ? savedRole : current)];
  const notices = [];
  const unreadable = new Set();
  if (goesOn) {
    context.push("This session starts in the idea role, not in build, because the user saved unfinished work in it.");
    notices.push("continuing as the idea agent");
  }

  for (const [kind, folder] of [["brief", "project/briefs/"], ["question", "docs/questions/"]]) {
    const items = openItems(status).filter(({ file }) => file.startsWith(folder));
    if (items.length === 0) continue;
    const named = ({ title, note }) => (note ? `${title} (${note.slice(0, 120).trim()})` : title);
    context.push(`Open ${kind}s:\n${items.map((item) => `- ${named(item)}: ${item.file}`).join("\n")}`);
    notices.push(`${items.length} open ${kind}(s): ${items.map(named).join(", ")}`);
  }

  // Checks of accepted work that need a device, a key or a real user: only their number.
  const waiting = section(status, "Waiting to be tested").split("\n").filter((line) => /^\s*- /.test(line)).length;
  if (waiting > 0) {
    context.push(`${waiting} check(s) of accepted work are waiting to be tested; they are listed in project/status.md. Remove a line once the user has checked it.`);
    notices.push(`${waiting} check(s) waiting to be tested`);
  }

  const pages = wikiPages();
  if (pages.length > 0) context.push(`Wiki pages, how the product works today:\n${pages.join("\n")}`);

  if (unfinished && source !== "compact") {
    context.push(
      `Left unfinished by an earlier session. Tell the user before the first task and offer to go on. Remove a line from project/status.md once its brief is written or its work is committed:\n${unfinished}`,
    );
    notices.push("unfinished work was saved");
  }

  // After compaction the session already knows the rest.
  if (source !== "compact") {
    const commits = git("log", "-5", "--format=%h %s");
    if (commits) context.push(`Latest commits:\n${commits}`);

    // A resumed session knows its own changes.
    const files = source === "resume" ? [] : uncommittedFiles();
    if (files.length > 0) {
      const more = files.length > MAX_FILES ? `\n- and ${files.length - MAX_FILES} more` : "";
      context.push(
        `Uncommitted files, perhaps unfinished work of an earlier session. Mention them to the user before the first task, and keep them out of commits they do not belong to:\n${files.slice(0, MAX_FILES).map((file) => `- ${file}`).join("\n")}${more}`,
      );
    }

    const problems = [...staleStatus(), ...longStatus(status), ...brokenLinks(),
      ...[...unreadable].slice(0, 5).map((file) => `cannot be read: ${file}`)];
    if (problems.length > 0) {
      context.push(`Tell the user about these before the first task:\n${problems.map((p) => `- ${p}`).join("\n")}`);
      notices.push(...problems);
    }
  }

  return { context, notices };

  // Both the Claude button and Codex save: use this section.
  function inProgress(status) {
    return section(status, "In progress");
  }

  // The text under "## name", up to the next heading of that level.
  function section(status, name) {
    return (new RegExp(`^## ${name}[ \\t]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(status)?.[1] ?? "").trim();
  }

  function uncommittedFiles() {
    // Only the project's own files, also when it is a subfolder of a repository.
    return git("-c", "core.quotePath=false", "status", "--porcelain", "--", ".")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.trim().replace(/^\S+\s+/, ""));
  }

  // Use the same paths as Markdown links and Git on every platform.
  function projectPath(file) {
    return path.relative(root, file).split(path.sep).join("/");
  }

  // Read from the files themselves, so there is no index that could go stale.
  function wikiPages() {
    return markdownFiles(path.join(root, "project", "wiki"))
      .sort()
      .map((file) => {
        const title = /^# (.+)$/m.exec(readText(file))?.[1] ?? path.basename(file, ".md");
        return `- ${title}: ${projectPath(file)}`;
      });
  }

  // Returns "" outside a git repository or before the first commit.
  function git(...args) {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 5000 });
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
      for (const [, link] of readText(file).matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)) {
        if (/^[a-z]+:/i.test(link)) continue;
        let decoded;
        try {
          decoded = decodeURI(link);
        } catch (error) {
          if (!(error instanceof URIError)) throw error;
          broken.push(`${projectPath(file)} has a malformed link: ${link}`);
          continue;
        }
        if (!fs.existsSync(path.resolve(path.dirname(file), decoded))) {
          broken.push(`${projectPath(file)} links to a missing file: ${link}`);
        }
      }
    }
    return broken.length > 5 ? [...broken.slice(0, 5), `${broken.length - 5} more broken links`] : broken;
  }

  function readText(file) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      unreadable.add(projectPath(file));
      return "";
    }
  }

  function markdownFiles(folder) {
    if (!fs.existsSync(folder)) return [];
    return fs
      .readdirSync(folder, { recursive: true })
      .filter((name) => name.endsWith(".md"))
      .map((name) => path.join(folder, name))
      // A folder can be called notes.md too. A dangling link stays, so it is reported.
      .filter((file) => !fs.statSync(file, { throwIfNoEntry: false })?.isDirectory());
  }
}

module.exports = { sessionContext };
