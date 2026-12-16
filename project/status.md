# Status

A plugin for Claude Code and Codex that gives one agent two roles in one folder: the idea agent decides with the user what to build, the build agent builds it. It works in real projects of one user on one Mac. It has not been published; the repository exists only on that Mac, so there is no backup yet.

It also runs in Codex ([001](decisions/001-claude-and-codex.md)); both are installed per project ([002](decisions/002-codex-files-in-the-project.md), [003](decisions/003-claude-plugin-per-project.md)). The shared rules are in `core/`, Claude's hooks in `hooks/` and Codex's in `codex/`. Setup hands the tool choice to `install.js`, which the user runs in their own terminal with `pnpm dlx github:replikduplik/double-agent` (`package.json` makes it the package's command); for Codex it copies the rules into the project's `.codex/double-agent/`, writes `.codex/hooks.json` and opens Codex for the trust screen. Tried from scratch in Codex on 16 December 2026, with the wiki reminder and the brief check by a subagent: [report](../docs/reports/2026-12-16-codex-setup-trial.md). What Codex offers is in [the trial report](../docs/reports/2026-12-15-codex-capabilities.md).

## Next
1. Publish it as a public GitHub repository (`replikduplik/double-agent`); the licence, changelog, marketplace file, install lines and CI are ready. Then try a clean install and one update (0.1.0 to 0.1.1) on another computer, also through the `pnpm dlx` line. Check that `--scope project` writes the plugin into `.claude/settings.json` and that someone who clones the project is offered it. Turn on Pages (Settings, Pages, Source: GitHub Actions) and check the explainer. `pnpm dlx` caches a package by its spec: running the same local tarball path again ran the old copy, so check that running the line again really updates. Keep `version` in `package.json` equal to `plugin.json`. Updates reach users only when `version` in `plugin.json` goes up.

## Waiting to be tested
- Desktop app: "Switch to build" in the question that follows a finished brief.
- Codex: a project used with both tools for a while, and a Codex agent actually running into the guard (in the setup trial it refused to try, and the copied guard was checked by feeding it hook input).
- A large task under the new rule for plans (more than one part, a new dependency or data format, or more than five files), in Claude Code and in Codex.
- Windows, a team project, and moving the technical foundation to `docs/architecture.md`.

## Open briefs
None.

## Open questions
None.
