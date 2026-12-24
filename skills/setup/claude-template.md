## How this project is run
This project uses double-agent: the idea agent decides what to build, the build agent builds it. Start a message with `idea:` or `build:` to switch; a new session starts as the build agent, unless unfinished work was saved as the idea agent.

- Read `project/status.md` first. It says where the project stands and lists open briefs and questions.
- `project/` belongs to the idea agent: `briefs/` (what to build), `decisions/` (lasting product choices and their reasons), `wiki/` (how the product works today, one page per topic). The build agent only updates `project/status.md` and the wiki.
- Everything else belongs to the build agent, including `docs/plans/`, `docs/questions/` and `docs/reports/`.
- Files under `project/` and `docs/` are written in the language the user writes in; file names are in English.
