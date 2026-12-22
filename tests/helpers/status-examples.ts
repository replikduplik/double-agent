// Every reader of project/status.md must see the same open rows: session start, the row above the
// prompt, acceptance and the handover check. tests/status.test.js cannot import TypeScript on every
// supported Node version and reads the list as JSON, so keep it valid JSON.
export const examples = [
  {"name": "colon", "row": "- [ ] [Tags](briefs/tags.md): awaiting user acceptance", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "comma", "row": "- [ ] [Tags](briefs/tags.md), awaiting user acceptance", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "two dashes", "row": "- [ ] [Tags](briefs/tags.md) -- Awaiting user acceptance.", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "Turkish note", "row": "- [ ] [Tags](briefs/tags.md) — Kullanıcı kabulü bekleniyor", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "progress", "row": "- [ ] [Tags](briefs/tags.md): phase 1 done, awaiting user acceptance next", "title": "Tags", "file": "project/briefs/tags.md", "pending": false},
  {"name": "extra words", "row": "- [ ] [Tags](briefs/tags.md): awaiting user acceptance on a phone", "title": "Tags", "file": "project/briefs/tags.md", "pending": false},
  {"name": "no note", "row": "- [ ] [Tags](briefs/tags.md)", "title": "Tags", "file": "project/briefs/tags.md", "pending": false},
  {"name": "dotted path", "row": "- [ ] [Tags](./briefs/../briefs/tags.md): awaiting user acceptance", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "encoded space", "row": "- [ ] [Mine](briefs/my%20tags.md): awaiting user acceptance", "title": "Mine", "file": "project/briefs/my tags.md", "pending": true},
  {"name": "indented", "row": "  - [ ] [Tags](briefs/tags.md): awaiting user acceptance", "title": "Tags", "file": "project/briefs/tags.md", "pending": true},
  {"name": "done", "row": "- [x] [Tags](briefs/tags.md): awaiting user acceptance"},
  {"name": "broken link", "row": "- [ ] [Tags](briefs/tags.md: awaiting user acceptance"},
  {"name": "malformed encoding", "row": "- [ ] [Tags](briefs/100%.md): awaiting user acceptance", "title": "Tags", "file": "project/briefs/100%.md", "pending": true},
  {"name": "outside the project", "row": "- [ ] [Tags](../../briefs/tags.md): awaiting user acceptance"}
]
