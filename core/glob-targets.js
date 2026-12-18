// Expand simple shell patterns one directory at a time. Never execute a shell
// or follow a recursive pattern through a tree of unknown size.
const fs = require("node:fs");
const path = require("node:path");
const { ParseError } = require("./shell.js");

const LIMIT = 4096;

function globTargets(absolute) {
  const root = path.parse(absolute).root;
  const parts = absolute.slice(root.length).split(path.sep);
  let candidates = [root];
  let remaining = LIMIT;
  for (const part of parts) {
    if (!/[?*[{]/.test(part)) {
      candidates = candidates.map(dir => path.join(dir, part));
      continue;
    }
    if (/[{[]/.test(part) || part.includes("**")) throw new ParseError("use explicit paths for complex write patterns");
    const matches = [];
    for (const dir of candidates) {
      let entries;
      try {
        entries = fs.readdirSync(dir);
      } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
        throw new ParseError("cannot list the write targets");
      }
      remaining -= entries.length;
      if (remaining < 0) throw new ParseError("too many possible write targets");
      for (const entry of entries) {
        if (matchesPart(part, entry)) matches.push(path.join(dir, entry));
      }
    }
    candidates = matches;
  }
  return candidates;
}

// A star can consume another character when the following literal fails.
function matchesPart(pattern, name) {
  let i = 0, j = 0, star = -1, retry = 0;
  while (j < name.length) {
    if (pattern[i] === "*") {
      star = i++;
      retry = j;
    } else if (pattern[i] === "?" || pattern[i] === name[j]) {
      i++;
      j++;
    } else if (star !== -1) {
      i = star + 1;
      j = ++retry;
    } else return false;
  }
  return i === pattern.length || pattern.slice(i) === "*";
}

module.exports = { globTargets };
