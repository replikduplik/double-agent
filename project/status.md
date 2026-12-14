# Status

A Claude Code plugin that gives one Claude two roles in one folder: the idea agent decides with the user what to build, the build agent builds it. It works in real projects of one user on one Mac. It has not been published; the repository exists only on that Mac, so there is no backup yet.

## Next
- Share it with friends through a private GitHub repository: add `.claude-plugin/marketplace.json`, an install line and an update note in the README, then try a clean install and one update (0.1.0 to 0.1.1) on another computer. Updates reach users only when `version` in `plugin.json` goes up.
- Choose a licence before the repository becomes public. MIT is proposed, not decided. Add a `CHANGELOG.md` with the first release.
- Say in the README and in setup that a project whose `.gitignore` has `build/` leaves out `skills/build/` when the plugin is copied in (`git add -f` fixes it).

## Waiting to be tested
- Desktop app: after "Save progress" in the idea role and `/clear`, the new session starts as idea.
- Desktop app: "Switch to build" in the question that follows a finished brief.
- Windows, a team project, and moving the technical foundation to `docs/architecture.md`.

## Open briefs
None.

## Open questions
None.
