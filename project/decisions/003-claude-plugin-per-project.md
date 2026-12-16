# 003 · The Claude Code plugin is installed per project

Decided 16 December 2026. Replaces the last sentence of the decision in [002](002-codex-files-in-the-project.md), that Claude Code support stays personal.

## Decision
The install line for Claude Code uses `--scope project`, so the plugin is written into the project's `.claude/settings.json`. The README, the explainer page and the installer show only this line, with a short warning against a global install. Whoever wants it only for themselves uses `--scope local`.

## Reason
A global install runs the hooks in every project the user opens, and a folder higher up that holds `project/status.md` would switch the roles on in every project below it. Installed per project, the hooks run only where the layout is used, and everyone who clones the project is offered the plugin, as with Codex in 002.

## Rejected
- **The default scope, `user`**, which the first install line used: one command for all projects, at the cost above.
