# Status

A Claude Code plugin that gives one Claude two roles in one folder: the idea agent decides with the user what to build, the build agent builds it. It works in real projects of one user on one Mac. It has not been published; the repository exists only on that Mac, so there is no backup yet.

Codex support is under way ([001](decisions/001-claude-and-codex.md)). The shared rules are in `core/`, Claude's hooks in `hooks/` and Codex's in `codex/`. The Codex hooks were tried in a sample project by hand, installed through its `.codex/hooks.json`; what Codex offers is in [the trial report](../docs/reports/2026-12-15-codex-capabilities.md).

## Next
Sharing waits for Codex setup, so that early users do not get an update that breaks their setup.
1. Setup asks which tools to install: Claude Code, Codex or both. For Codex it writes `.codex/hooks.json` and an `AGENTS.md` that points to `CLAUDE.md`, and tells the user to trust the hooks once. The README says what differs between the tools: no row of buttons in Codex, and Codex runs a tool when its hook cannot start at all (no Node, or no git in the project).
2. Decide whether the wiki reminder before a commit should also run in Codex; it does not yet.
3. Share it with friends through a private GitHub repository: add `.claude-plugin/marketplace.json`, an install line and an update note in the README, then try a clean install and one update (0.1.0 to 0.1.1) on another computer. Updates reach users only when `version` in `plugin.json` goes up.

Also before sharing:
- Choose a licence before the repository becomes public. MIT is proposed, not decided. Add a `CHANGELOG.md` with the first release.
- Say in the README and in setup that a project whose `.gitignore` has `build/` leaves out `skills/build/` when the plugin is copied in (`git add -f` fixes it).
- `AGENTS.md` in this repository was made by Codex from `CLAUDE.md` and is not committed. It names commands that do not exist (`Codex plugin test .`); replace it with a pointer to `CLAUDE.md` in step 1.

## Waiting to be tested
- Desktop app: after "Save progress" in the idea role and `/clear`, the new session starts as idea.
- Desktop app: "Switch to build" in the question that follows a finished brief.
- Windows, a team project, and moving the technical foundation to `docs/architecture.md`.

## Open briefs
None.

## Open questions
None.
