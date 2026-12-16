# Codex setup, wiki reminder and brief check

Trial of 16 December 2026, in a fresh sample project (a small to-do module) in the Codex desktop app. The user drove Codex; results were checked in Codex's session logs and in git. Each line says whether it passed, failed or was not tried.

## Setup
- **Passed: the agent leaves the tool choice to the user.** Following the setup skill, Codex did not pick Claude Code or Codex and said the installer would ask.
- **Seen: Codex cannot open a terminal for the user.** It gave the installer command instead; the user ran it in their own terminal and picked Codex.
- **Passed: the installer.** It copied 18 files to `.codex/double-agent/`, wrote `.codex/hooks.json` and `AGENTS.md`, found the Codex CLI and opened it; the user trusted the hooks there. Back in the chat, Codex wrote `project/status.md` and the section in `CLAUDE.md`.
- **Passed: an update.** Running the installer again replaced the copy, did not ask to trust the hooks again and, after a fix, said the project was already set up.
- **Seen: `pnpm dlx` caches a package by its spec.** Running a changed tarball from the same path ran the old copy; a new file name was needed.
- **Passed in a pseudo-terminal: the other choices.** "Claude Code" wrote nothing and showed how to load the plugin; "Both" wrote the Codex files and showed the next step for each tool.
- **Failed, then fixed: closing the input at a question.** Ctrl+D or Ctrl+C at the question printed a stack trace. The installer now stops quietly and says that nothing more was installed.
- **Not tried:** the GitHub line and the marketplace install, which need the public repository.

## Roles and guard
- **Passed: a new session is the build agent.** The build instructions reached the session through the session start hook.
- **Not reached: the guard in Codex.** Asked to write a brief as build, and then to try anyway so the guard would answer, Codex refused both times without a tool call. The copied guard was checked by feeding it Codex's hook input: it denied a brief and `.codex/hooks.json` and allowed an ordinary file.

## Wiki reminder
- **Failed, then fixed: a commit that names its files.** Codex committed with `git commit --only … -- todo.js`, which stages nothing, so the reminder let it through. It now counts the named files, in both tools.
- **Passed after the fix.** The first commit for `Brief: 2026-12-16-remove-task` was stopped. Codex found a wiki page that already described the change and ran the same commit again, which went through.

## Brief check with fresh eyes
- **Passed.** In an `idea:` session, after writing the brief, Codex started a subagent with `spawn_agent` and `fork_turns: "none"`, so it saw none of the conversation. The subagent read `CLAUDE.md`, `status.md`, the brief, the wiki page and the code, wrote nothing, and returned three questions that change what gets built (a command line interface or not, how `list()` shows priority, what an unknown priority does). The idea agent turned them into proposals and asked the user before adding them to the brief.

## Personal rules
- Codex followed the user's own Codex rules: on `main` it opened a branch before working, and again when asked to commit. This comes from the user's settings, not from double-agent.
- **Measured: the personal session start hook repeats little.** In the same project the user's own hook printed about 300 bytes (handoff note, git status, last commits) and double-agent's about 6,500 bytes, nearly all of it the role's instructions. Only the last commits and the uncommitted files appear in both, about 70 tokens; not worth changing either hook.

## Plans for large tasks
- **Changed, not tried.** On 15 December Codex changed six files without a plan, and the build rules did not say what counts as large. They now do: more than one part of the product, a new dependency or data format, or more than five files; when unsure, the agent asks whether a plan is wanted.
