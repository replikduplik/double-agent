# Writing a plan

Write it to `docs/plans/YYYY-MM-DD-short-title.md`. The first line links its brief, such as `Brief: [Search filter](../../project/briefs/2026-12-14-search-filter.md)`. For a brief with phases, plan only the phase that is next.

- Sections: Approach (which parts change and why this way), Not changing (data, settings, dependencies that stay), Decisions (only technical choices with a real alternative: the choice, the rejected option, why), Steps, Risks (what could break, what cannot be verified). The plan is for the user to approve, not code to copy: no code blocks.
- Each step names its files and the check that proves it with the result you expect, such as "`npm test`: the 3 new tests pass". One commit per step. No vague steps such as "handle errors as needed".
- Before asking for approval, go through the "Done when" list and point each line to a step; add a step for any line left over.

Then wait for approval.
