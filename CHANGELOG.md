# Changelog

## 0.1.2 · 17 December 2026

- **Ideas kept for later.** When you tell the build agent "not now" about its ideas, it writes them down at once and every session reminds you, until the idea agent turns each into a brief, keeps it in `project/ideas.md` or drops it with you.
- **The idea agent commits what it writes.** After you say yes, the brief and its decisions go into a commit of their own, so they are safe and visible from every worktree.
- **Checks that wait for later.** A brief you accept closes even if some checks need a phone or a key you do not have yet. They move to "Waiting to be tested" on the status page, and a new session counts them.
- **Where a brief stands.** A new session announces the note after a brief's link, such as "phase 1 done, phase 2 next".
- **Checks before every commit.** The build agent runs the project's checks before it commits, also when you have already tried and accepted the work.
- **A stronger guard.** `git stash`, `git clean`, `git reset --hard` and `git apply` can no longer sweep away a brief that is not committed. On Windows, a brief named with a Git Bash path such as `/c/Users/...` is guarded too.
- **Install with npm.** `npx --allow-git=root github:replikduplik/double-agent` works as well as the `pnpm dlx` line.
- **Fixes.** The wiki reminder works in a project inside a subfolder of a repository, and only that project's files count as uncommitted. Setup writes briefs in the current form. If the role cannot be read, your message still goes through, with a warning. The row above the prompt counts open briefs the same way as session start.
- **Shorter instructions.** The rules for plans, commits and writing a brief are read only when needed, so every session reads less.

## 0.1.1 · 17 December 2026

- **Brainstorming goes to the idea agent.** When you ask the build agent for ideas or a review turns some up, it names each in one line and offers to switch, instead of designing them in build.
- **Briefs in phases.** A brief can hold phases, each usable on its own with its own "Done when". It also says where the change touches the code and keeps undecided ideas under "Later". The build agent builds one phase at a time.
- **Plans with a fixed shape.** Approach, what does not change, decisions, steps and risks. Each step names its files and the check that proves it, and every "Done when" line points to a step.
- **The build session opens itself.** In the Claude desktop app, picking a new session after the brief makes the idea agent open it in the same folder.

## 0.1.0 · 16 December 2026

The first release.

- **Two roles in one folder.** The idea agent talks a topic through and writes decisions and a brief under `project/`; the build agent builds the brief. A guard keeps each role out of the other's files.
- **Switching roles.** Start a message with `idea:` or `build:`. In Claude Code there is also a row of buttons above the prompt and **Save progress**, which lets the next session go on in the saved role.
- **Session start.** A new session hears its role, the open briefs and questions, the last commits and uncommitted files, and gets a warning when `project/status.md` has fallen behind.
- **Wiki.** `project/wiki/` says how the product works today. A commit for a brief that changes code but no wiki page is stopped once.
- **Setup.** `/double-agent:setup` writes `project/status.md` and a section in `CLAUDE.md`, and can bring an existing roadmap, decision log or handoff notes into the layout.
- **Installed per project.** Claude Code gets the plugin with `--scope project`, so its hooks run only where the layout is used.
- **Codex.** Everything above runs in Codex too, apart from the buttons and **Save progress**. `pnpm dlx github:replikduplik/double-agent` asks which tools you use, copies the rules into `.codex/double-agent/`, writes `.codex/hooks.json` and opens Codex so you can trust the hooks.
