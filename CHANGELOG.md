# Changelog

## 0.1.0 · 16 December 2026

The first release.

- **Two roles in one folder.** The idea agent talks a topic through and writes decisions and a brief under `project/`; the build agent builds the brief. A guard keeps each role out of the other's files.
- **Switching roles.** Start a message with `idea:` or `build:`. In Claude Code there is also a row of buttons above the prompt and **Save progress**, which lets the next session go on in the saved role.
- **Session start.** A new session hears its role, the open briefs and questions, the last commits and uncommitted files, and gets a warning when `project/status.md` has fallen behind.
- **Wiki.** `project/wiki/` says how the product works today. A commit for a brief that changes code but no wiki page is stopped once.
- **Setup.** `/double-agent:setup` writes `project/status.md` and a section in `CLAUDE.md`, and can bring an existing roadmap, decision log or handoff notes into the layout.
- **Installed per project.** Claude Code gets the plugin with `--scope project`, so its hooks run only where the layout is used.
- **Codex.** Everything above runs in Codex too, apart from the buttons and **Save progress**. `pnpm dlx github:replikduplik/double-agent` asks which tools you use, copies the rules into `.codex/double-agent/`, writes `.codex/hooks.json` and opens Codex so you can trust the hooks.
