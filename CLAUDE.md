# double-agent

A plugin for Claude Code and Codex. `README.md` is for users, `docs/workflow.md` explains the workflow, `docs/design.md` holds the design decisions, their reasons and the trials. `site/index.html` is the explainer published on GitHub Pages; bring it up to date when the workflow or the install steps change.

## How this project is run
This repository uses the file layout of double-agent, but the plugin is not loaded here: a broken guard would block its own repair, and it would be unclear which version is at work. So there are no roles, buttons or guard in this folder. Try the plugin in a separate sample project.

- Read `project/status.md` first. It says where the project stands and lists open briefs and questions.
- `project/briefs/` says what to build, `project/decisions/` holds lasting product choices and their reasons. Agree on product choices with the user before writing code. Earlier decisions are in `docs/design.md`.
- When work is finished, bring `project/status.md` up to date in the same commit. It describes only the present.
- Files under `project/` and `docs/` are written in English; file names are in English.
- Checks: `node --test tests/*.test.js`, `claude plugin test .` and `claude plugin validate .`

## Technical foundation
- Hooks are plain Node scripts without dependencies, so the plugin runs right after it is installed.
- The rules live once, in `core/`. `hooks/` (Claude Code) and `codex/` (Codex) only read their tool's input and print its output. Change a rule in `core/`, never in one tool's folder.
- Codex lets a tool run when its hook fails, so every Codex guard error must block with exit code 2.
- `hooks/register.tsx` only shows and asks. The scripts enforce the roles, so everything works where the mod is not drawn.
- A role's instructions live only in its `SKILL.md`; the hooks read them from there.
- Roles are stored outside the project, in `CLAUDE_PLUGIN_DATA`. Claude can never change its own role, only offer the switch.
- Without `project/status.md` in a project, the plugin does nothing.
- The instructions are read in every session: keep them short, and try a change in a real session before calling it done.

## Keep out
The repository will be shared: no home folder paths, e-mail addresses, real usage data or names of other projects.
