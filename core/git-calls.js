const path = require("node:path");
const { ParseError, splitCommand, tokenize } = require("./shell.js");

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
    let at = 0;
    while (args[at]?.startsWith("-")) {
      const flag = args[at++];
      if (["-C", "-c", "--config-env", "--git-dir", "--work-tree"].includes(flag)) at++;
    }
    return !["add", "commit"].includes(args[at]) ? [] : [{ name: args[at], args: args.slice(at + 1) }];
  });
}

module.exports = { gitCalls, commitPaths };
