// Read-only handover check for the "write and commit" choice. Inspect the
// committed status, since unrelated work may still be present on disk.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { OPEN_ITEM } = require("./session-context.js");

function verifyBrief(root, before, brief) {
  if (!/^project\/briefs\/[\w-]+\.md$/.test(brief)) throw new Error("Expected a project/briefs/ filename.");
  function git(...args) {
    return execFileSync("git", ["--no-optional-locks", ...args], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000,
    });
  }

  const [head, ...parents] = git("rev-list", "--parents", "-1", "HEAD").trim().split(" ");
  if (head === before || parents.join(" ") !== (before === "unborn" ? "" : before)) {
    throw new Error("No new commit directly following the recorded starting point.");
  }
  const files = git("diff-tree", "--relative", "--root", "--no-commit-id", "-r", "--name-only", "-z", head).split("\0");
  if (!files.includes(brief)) throw new Error("The new commit must include the requested brief.");
  // If status did not change, its committed link below was already open in
  // the parent. Only an existing brief may use this amendment path.
  if (!files.includes("project/status.md")) {
    if (before === "unborn") throw new Error("A first commit must include project/status.md.");
    git("cat-file", "-e", before + ":./" + brief);
  }
  const status = git("show", head + ":./project/status.md");
  if (![...status.matchAll(OPEN_ITEM)].some(([, , link]) => path.posix.join("project", link) === brief)) {
    throw new Error("The committed status lacks the open brief link.");
  }
  git("cat-file", "-e", head + ":./" + brief);
  git("diff", "--quiet", "--no-ext-diff", head, "--", brief);
  return head;
}

if (require.main === module) {
  try {
    const head = verifyBrief(process.cwd(), process.argv[2], process.argv[3]);
    console.log("Verified brief commit " + head);
    console.log("After all brief checks pass, ask the separate Switch to build question before finishing, including on retries. Wait for the choice.");
  } catch (error) {
    console.error("Stay in Idea. Do not offer Build or a new session. " + error.message);
    process.exitCode = 1;
  }
}

module.exports = { verifyBrief };
