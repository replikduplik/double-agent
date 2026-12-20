// Inspect Git's proposed snapshot. Never stage files, follow working-tree
// symlinks or pass arguments from the user's shell command to Git.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { gitCalls, commitPaths } = require("./git-calls.js");

const sources = ["project/status.md", "project/briefs", "project/decisions"];
const separate = "Stage the approved changes separately, review git diff --cached, then run git commit without paths or automatic staging so the project links can be checked.";

function links(text) {
  const found = new Set();
  let fence;
  for (const line of text.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    for (const [, url] of line.replace(/`[^`]*`/g, "").matchAll(/\]\(<?([^\s#?<>()]+\.md)(?:[?#][^\s)>]*)?>?(?:\s+"[^"]*")?\)/gi)) {
      if (!/^(?:[a-z][\w+.-]*:|\/)/i.test(url)) found.add(url);
    }
  }
  return found;
}

function checkCommitLinks(command, root, cwd = root) {
  if (!command.includes("commit")) return;
  const calls = gitCalls(command);
  const commits = calls.filter(c => c.name === "commit");
  if (!commits.length) return;

  // Layouts are also supported outside Git and below a repository root.
  let repo = root;
  while (!fs.existsSync(path.join(repo, ".git"))) {
    if (path.dirname(repo) === repo) return;
    repo = path.dirname(repo);
  }

  function git(...args) {
    const r = spawnSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", timeout: 5000 });
    if (r.error || r.status !== 0) throw new Error("Cannot inspect Git index");
    return r.stdout;
  }

  try {
    const raw = git("diff", "--cached", "--raw", "-z", "--no-abbrev", "--no-renames", "--relative",
      "--no-ext-diff", "--no-textconv", "--", ...sources);
    // Explicit paths and automatic staging can replace the inspected index.
    const paths = calls.flatMap(c => c.name === "add" ? c.args.filter(a => !a.startsWith("-")) : commitPaths(c.args));
    const automatic = calls.some(c => c.args.some(a =>
      /^(-[a-zA-Z]*[apiA][a-zA-Z]*|--all|--include|--interactive|--patch|--update|--pathspec-from-file.*)$/.test(a)));
    if (paths.length || automatic || calls.length > 1) {
      const dirty = git("status", "--porcelain=v1", "--no-renames", "-z", "-uall", "--", ...sources);
      const touchesSource = paths.some(file => {
        if (/[*?$[\]]/.test(file) || file.startsWith(":")) return true;
        const rel = path.relative(root, path.resolve(cwd, file)).split(path.sep).join("/");
        return !rel || sources.some(src => src === rel || src.startsWith(rel + "/") || rel.startsWith(src + "/"));
      });
      if (dirty && (raw || automatic || touchesSource || !paths.length)) return separate;
    }
    if (!raw) return;
    const changes = raw.split("\0");
    if (changes.pop() !== "" || changes.length % 2) return separate;
    const prefix = path.relative(repo, root).split(path.sep).join("/");
    const markdown = ":(top,glob,icase)**/*.md";
    let index;
    for (let i = 0; i < changes.length; i += 2) {
      const [, , before, after, status] = changes[i].split(" ");
      const file = changes[i + 1];
      if (!file.endsWith(".md") || status === "D") continue;
      if (!/^[AMT]$/.test(status)) return separate;
      const old = status === "A" ? new Set() : links(git("cat-file", "blob", before));
      for (const url of links(git("cat-file", "blob", after))) {
        if (old.has(url)) continue;
        let target;
        try {
          target = path.posix.join(path.posix.dirname(file), decodeURIComponent(url));
        } catch {
          return 'Malformed Markdown link in ' + JSON.stringify(file) + '. Ask before correcting it.';
        }
        if (!index) {
          index = new Set(git("ls-files", "--cached", "--full-name", "-z", "--", markdown).split("\0"));
          // git add -N records the path but leaves its contents out of the commit.
          const pending = git("diff", "--name-only", "-z", "--no-relative", "--no-renames", "--no-ext-diff",
            "--no-textconv", "--ita-invisible-in-index", "--diff-filter=A", "--", markdown);
          for (const name of pending.split("\0")) index.delete(name);
        }
        if (!index.has(path.posix.join(prefix, target))) {
          return JSON.stringify(file) + " links to " + JSON.stringify(target) +
            " outside the proposed commit. Stop and ask whether to include the target or correct the link. Never force-add ignored files.";
        }
      }
    }
  } catch {
    return "Could not verify project links in Git. Inspect the index and resolve the error before committing.";
  }
}

module.exports = { checkCommitLinks };
