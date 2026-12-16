# Status

A Claude Code plugin that gives one Claude two roles in one folder: the idea agent decides with the user what to build, the build agent builds it. It works in real projects of one user on one Mac. It has not been published; the repository exists only on that Mac, so there is no backup yet.

It also runs in Codex ([001](decisions/001-claude-and-codex.md)). The shared rules are in `core/`, Claude's hooks in `hooks/` and Codex's in `codex/`. Setup hands the tool choice to `install.js`, which the user runs in their own terminal with `pnpm dlx github:replikduplik/double-agent` (`package.json` makes it the package's command); for Codex it copies the rules into the project's `.codex/double-agent/`, writes `.codex/hooks.json` and opens Codex for the trust screen. Tried from scratch in Codex on 16 December 2026: the agent cannot open a terminal there and gives the command instead. What Codex offers is in [the trial report](../docs/reports/2026-12-15-codex-capabilities.md).

## Next
1. Share it with friends through a private GitHub repository: add `.claude-plugin/marketplace.json`, an install line and an update note in the README, then try a clean install and one update (0.1.0 to 0.1.1) on another computer, also through the `pnpm dlx` line: not yet known whether it reaches a private repository. `pnpm dlx` caches a package by its spec: running the same local tarball path again ran the old copy, so check that running the line again really updates. Keep `version` in `package.json` equal to `plugin.json`. Updates reach users only when `version` in `plugin.json` goes up.

Also before sharing:
- Choose a licence before the repository becomes public. MIT is proposed, not decided. Add a `CHANGELOG.md` with the first release.
- Say in the README and in setup that a project whose `.gitignore` has `build/` leaves out `skills/build/` when the plugin is copied in (`git add -f` fixes it).

## Waiting to be tested
- Desktop app: after "Save progress" in the idea role and `/clear`, the new session starts as idea.
- Desktop app: "Switch to build" in the question that follows a finished brief.
- Codex: a project used with both tools for a while, and a Codex agent actually running into the guard (in the setup trial it refused to try, and the copied guard was checked by feeding it hook input).
- Windows, a team project, and moving the technical foundation to `docs/architecture.md`.

## Open briefs
None.

## Open questions
None.
