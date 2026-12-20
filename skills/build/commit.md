# Before every commit

Read and follow `../commit-scope.md` relative to this file. Check individual changed blocks even when a file belongs to the task.

## Checks
Run the project's checks after your last change and read the output, even when the user has tried the work and accepted it: their trial does not show what the checks cover. If one fails, fix it or tell the user before you commit. Say the result in your report, such as "12 tests pass".

## Status
`project/status.md` describes only the present: no history and no list of finished work, because commits and briefs already hold that. Keep it within 30 lines and bring it up to date in the same commit.
- Remove the unchecked link from "Open briefs" only after the user explicitly accepts the whole brief. Even a final implementation commit must keep the link and its "awaiting user acceptance" note if acceptance is still pending. The idea agent usually commits the brief and its decisions; include an uncommitted one only if it belongs to the approved scope. You cannot edit it.
- If the user accepts the work but some "Done when" lines can only be checked later, such as on a real device or with a key you do not have, the brief still closes. Move those lines under "## Waiting to be tested" in `status.md`, creating the section if needed, one line each with a link to its brief: `- [Search filter](briefs/2026-12-14-search-filter.md): works offline on a phone`. Remove a line once the user has checked it. If the check fails, that is a bug to fix, not a reason to reopen the brief.
- If you commit before that, for a phase or part of the work, keep the line and say what exists now, what is still missing or untested. Put where the brief stands on its own line, after the link, such as `- [ ] [Search filter](briefs/2026-12-14-search-filter.md): phase 1 done, phase 2 next`; a new session announces that note with the brief.
- End the commit message with a line naming the brief, such as `Brief: 2026-12-14-search-filter`, so the reason can be found from the code later.

## Wiki
If the work changed how the product behaves, bring the wiki page of that topic up to date in the same commit, with or without a brief, and tell the user which page you changed. Add `project/wiki/short-topic.md` if the topic has no page yet, only for the topic you worked on. A page starts with `# Title` and lists what the user can see or rely on today, in a few short lines: no history, no reasons, no code details, nothing planned. Its last line links the brief that last changed it, if there was one, such as `Last change: [Search filter](../briefs/2026-12-14-search-filter.md)`. A fix that makes the product do what the page already says leaves the page alone.

## Technical foundation
The "Technical foundation" section of `CLAUDE.md` holds the lasting technical choices with a short reason and the rules that code must not break, such as "the core imports no UI code". If the project already keeps this somewhere else, use that place. Add the section once the first such choice has been made and built, and keep it current in the same commit. Write only what exists in the code now, nothing planned, and nothing a look at the package file or the folders already tells. When it grows past about 15 lines, move it to `docs/architecture.md` and leave a line in `CLAUDE.md` that says to read that file before changing the structure. Ask the user before you change something it says. If a command can check a rule, propose adding that to the project's checks.

## Report
Write a report to `docs/reports/` only for what git will not show: a deviation from the brief, something unverified, an approach that failed. It starts with a link to its brief, as a plan does.
