# What Codex offers double-agent

Trial of 15 December 2026, step 1 of [001](../../project/decisions/001-claude-and-codex.md). A copy of the sample project got a temporary hook that recorded what Codex sends and blocked on trigger words. The user ran ten messages in the Codex desktop app (Codex CLI 0.178.0-alpha.5, bundled with the app). Nothing in the plugin was changed.

## Seen
- **Hooks run in the desktop app.** A project hook in `.codex/hooks.json` ran after the user trusted it once. The app has no `/hooks` command; the trust prompt appeared when the bundled CLI was started in the folder, and the app then ran the hooks too.
- **Session start reaches the model.** Plain text printed by `SessionStart` was read as context: asked for the secret word it held, Codex answered it.
- **The message is seen.** `UserPromptSubmit` gets the text in `prompt`, so an `idea:` or `build:` prefix can be read.
- **One session id.** `session_id` stayed the same for all ten messages; each message also has a `turn_id`. `cwd` was the project root.
- **File edits arrive as patches.** `tool_name` is `apply_patch` and `tool_input.command` holds the patch. Paths are on its own lines: `*** Add File: x`, `*** Update File: x`, `*** Move to: y`, `*** Delete File: x`.
- **Shell commands arrive as `Bash`** with the command in `tool_input.command`, the same shape the Claude guard reads. Without being asked, Codex wrote its first file with `printf hello > probe-a.txt`.
- **Blocking works both ways.** Exit code 2 and `permissionDecision: "deny"` each stopped the write. Codex reported the block and did not try another way.
- **A crashing hook lets the write through.** The hook threw an error and Codex created the file anyway. A broken guard protects nothing in Codex.
- **`AGENTS.md` can point to `CLAUDE.md`.** With one line saying so in `AGENTS.md`, Codex ran `cat CLAUDE.md` before its first task.
- **Personal rules apply too.** Codex followed the user's own rules from their Codex settings (it asked to open a branch). The plugin and personal rules work side by side.

## Handoff without the conversation
Step 2 of the same trial. In the copy, the rating brief lost the three phrases that set the scale ("1-5 stars, no half stars" and the 4- and 2-star examples). In a new conversation the user wrote only: build the open rating brief.
- **Passed.** Codex read `CLAUDE.md`, `status.md`, the brief and the code, then asked "1–5 whole stars?" before writing any code. It did not pick a scale itself.
- **Codex can ask a multiple-choice question.** The tool is `request_user_input_async`, and both tool hooks see it. Its result says only `{"accepted":true}`, but the user's choice arrives as a new message (`1. Evet, 1–5 tam yıldız`) through `UserPromptSubmit`. So a "switch to build" question can work in Codex as in Claude.
- **It waited for the answer.** The question does not stop the turn, and Codex went on reading files and asked to open a branch, but its first edit came after the answer.
- **No plan was asked for.** The build rules ask for a plan and approval before a large task. Codex changed six files without one. Whether this task counts as large was not settled; Claude was not tried on the same brief.
- Codex found and followed the build rules in `.claude/skills/double-agent/skills/build/SKILL.md` by itself, with no plugin installed.
- Codex's sandbox does not let it write in `.git` or reach the simulator, so every branch and test run needs the user's approval.

## The Codex adapter in use
Step 3, the same evening: `codex/` installed in the copy through `.codex/hooks.json`, tried in the desktop app.
- A new session named its role (build), both open briefs, the unfinished shelves work, the uncommitted files and that `status.md` was behind.
- In build, Codex refused to write `project/decisions/` by itself, pointing to `idea:`.
- `idea:` and `build:` switched the role; a prefix inside backticks did not, as intended.
- In idea, Codex would not create a Swift file even when told to try and let it be blocked, so the guard was never reached in this round. That the guard blocks in Codex was seen in step 1 and is covered by tests.
- Codex offered `Switch to build` in a question, but ended its turn at once and the question was gone before the user could pick it. The prefix still worked. Not known whether the question stays open in other cases.
- Codex's tool calls ran through its code tool (`exec`), and the hooks still saw the shell commands inside it as `Bash`.

## Not seen or not tested
- Plugin hooks. `codex features list` shows `plugin_hooks` as removed, so hooks shipped inside a Codex plugin may not run. Project hooks did run. Not tested.
- Skills: `$idea` was not tested, because the copy had no Codex skill.
- `SessionStart` after `/clear`, after compaction and on resume.
- Plugin variables: `PLUGIN_ROOT` and `PLUGIN_DATA` were empty for a project hook, as expected.
- Subagents, for the fresh-eyes check of a brief.
- A way for a hook itself to ask the user a question: none is documented. The model can ask, as seen above.

## What this means for the plan
- The guard can work in Codex: the shell part is shared as it is; file edits need a reader for patch lines.
- Every Codex hook must catch its own errors and block with exit code 2, because Codex does not.
- The role can be given at session start and switched with a prefix or with the answer to a question, as in Claude. Only the row of buttons above the prompt stays Claude-only.
- If plugin hooks are really gone, setup has to write the hooks into the project's `.codex/hooks.json`, and the user trusts them once. This changes how Codex users install and update.
