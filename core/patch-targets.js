// The files an apply_patch call adds, changes, moves or deletes. A patch looks like this:
//   *** Begin Patch
//   *** Update File: notes.txt
//   *** Move to: old/notes.txt
//   @@
//   -hello
//   +hello world
//   *** End Patch
const path = require("node:path");
const { nativePath } = require("./shell.js");

const FILE_LINE = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/;

// Returns absolute paths. Throws when the text is not a patch, so the guard can block it.
function patchTargets(patch, cwd) {
  const lines = String(patch).split(/\r?\n/);
  if (lines[0].trim() !== "*** Begin Patch") throw new Error("the edit is not a patch the guard can read");
  const targets = [];
  for (const line of lines) {
    const match = FILE_LINE.exec(line);
    if (match) targets.push(path.resolve(cwd, nativePath(match[2].trim())));
  }
  if (targets.length === 0) throw new Error("the patch names no file");
  return targets;
}

module.exports = { patchTargets };
