# 002 · Codex support lives in the project

Decided 16 December 2026. Partly replaced by [003](003-claude-plugin-per-project.md): the Claude Code plugin is now installed per project too.

## Decision
When the user picks Codex at setup, the installer writes the Codex part into the project: the copy of the rules in `.codex/double-agent/`, the hooks in `.codex/hooks.json` and the pointer in `AGENTS.md`. These files are committed with the project. Claude Code support stays personal: each user installs the plugin in their own Claude Code.

There is no separate settings file that records which tools were chosen. The files that exist in the project show it.

## Reason
Everyone who clones the project gets the same roles and the same guard in Codex, without installing anything themselves. The paths in `.codex/hooks.json` start from the project's git root, so they do not depend on one computer.

## Rejected
- **Keeping the choice in a personal settings file**, as the design guide of 15 December proposed. Others who clone the project would then work in Codex without the guard, and nothing would tell them.
