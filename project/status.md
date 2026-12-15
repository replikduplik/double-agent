# Status

A Claude Code plugin that gives one Claude two roles in one folder: the idea agent decides with the user what to build, the build agent builds it. It works in real projects of one user on one Mac. It has not been published; the repository exists only on that Mac, so there is no backup yet.

## Next
Codex support comes first, in this order ([001](decisions/001-claude-and-codex.md)). Sharing waits for it, so that early users do not get an update that breaks their setup.
1. Find out what Codex offers: whether it can run a script at session start, block a write before it happens, and ask the user to choose a role. Separate what was seen from what is assumed.
2. In a sample project, have Codex build a brief written in Claude Code, without the conversation. It passes if Codex asks about a decision left out of the brief instead of making one up.
3. Depending on the result, write the rules once for both tools, add a Codex adapter and let setup ask which tools to install.
4. Share it with friends through a private GitHub repository: add `.claude-plugin/marketplace.json`, an install line and an update note in the README, then try a clean install and one update (0.1.0 to 0.1.1) on another computer. Updates reach users only when `version` in `plugin.json` goes up.

Also before sharing:
- Choose a licence before the repository becomes public. MIT is proposed, not decided. Add a `CHANGELOG.md` with the first release.
- Say in the README and in setup that a project whose `.gitignore` has `build/` leaves out `skills/build/` when the plugin is copied in (`git add -f` fixes it).
- `AGENTS.md` in this repository was made by Codex from `CLAUDE.md` and is not committed. It names commands that do not exist (`Codex plugin test .`); fix or remove it in step 3.

## Waiting to be tested
- Desktop app: after "Save progress" in the idea role and `/clear`, the new session starts as idea.
- Desktop app: "Switch to build" in the question that follows a finished brief.
- Windows, a team project, and moving the technical foundation to `docs/architecture.md`.

## Open briefs
None.

## Open questions
None.
