import { expect, test } from 'claude-code/testing'
import { examples } from './helpers/status-examples'

const STATUS = `# Status

## Open briefs
- [ ] [Search filter](briefs/a.md)
- [x] [Old](briefs/b.md)

## Open questions
- [ ] [Trash limit](../docs/questions/q.md)
- [ ] [Colours](../docs/questions/c.md)
`
const ROLE_FILE = '/data/roles/s1'
// The same session key used by core/change-check.js for s1.
const PAUSE_FILE = '/data/roles/paused-fe10cf2b755008ff185213842d28f7c124fac19f5c2e08ff978db6f42a71198e'

const BAND = {
  plugin: 'double-agent',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

// Stands for the engine: a project folder and the plugin's data folder in memory.
function engine(on: any, files: Record<string, string>, gitStatus = '') {
  on('process.run', () => ({ value: { exitCode: 0, stdout: gitStatus, stderr: '' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PROJECT_DIR: '/app', CLAUDE_PLUGIN_DATA: '/data' } }))
  on('fs.read', (_: unknown, e: { path: string }) => {
    const text = files[e.path]
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    files[e.path] = e.text
    return { value: undefined }
  })
}

const START = { cwd: '/app', surface: 'desktop', isInteractive: true } as const

test('a stopped turn shows the affected path until the user resumes', async ($, on) => {
  const files: Record<string, string> = { '/app/project/status.md': STATUS }
  engine(on, files)
  on('turn.complete', () => ({ text: '' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const warning = 'Session paused. Protected files changed during build: "project/briefs/guard-test.md".'
  files[PAUSE_FILE] = warning + '\nMake no more tool calls, including reads.'
  await $.turn.complete({ answer: '', durationMs: 20, isAborted: false, turnId: 't1', reason: 'answer' })
  expect((await ui.find({ type: 'Text', text: /Session paused/ }))?.text).toBe(warning)
  expect((await ui.find({ type: 'Text', text: /^🔨 build$/ }))?.text).toBe('🔨 build')
  expect(await ui.find({ key: 'save' })).toBeTruthy()
  expect(await ui.find({ key: 'switch' })).toBeTruthy()
  delete files[PAUSE_FILE]
  await $.turn.start({ text: 'Keep my edits.', turnId: 't2' })
  expect(await ui.find({ type: 'Text', text: /Session paused/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /build/ }))?.text).toBe('🔨 build')
  await ui.unmount()
})

test('the row shows the role and what is open', async ($, on) => {
  engine(on, { '/app/project/status.md': STATUS })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /build/ }))?.text).toBe('🔨 build')
  const open = await ui.find({ type: 'Text', text: /open/ })
  expect(open?.text.trim()).toBe('· open brief: Search filter · 2 open questions')
  await ui.unmount()
})

test('an invalid role record never displays a guessed role or switch button', async ($, on) => {
  engine(on, { '/app/project/status.md': STATUS, [ROLE_FILE]: 'build invalid' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /idea|build/ })).toBeFalsy()
  expect(await ui.find({ type: 'Button' })).toBeFalsy()
  await ui.unmount()
})

test('links written another way count the same as at session start', async ($, on) => {
  const status = '## Open briefs\n- [ ] [Tags](./briefs/t.md)\n- [ ] [Trash limit](../project/../docs/questions/q.md)\n- [ ] [Elsewhere](../docs/plans/p.md)\n- [ ] [Outside](../../docs/questions/o.md)\n- [ ] [Above](../../../project/briefs/x.md)\n'
  engine(on, { '/app/project/status.md': status })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const open = await ui.find({ type: 'Text', text: /open/ })
  expect(open?.text.trim()).toBe('· open brief: Tags · open question: Trash limit')
  await ui.unmount()
})

test('the button switches the role and back', async ($, on) => {
  const files: Record<string, string> = { '/app/project/status.md': STATUS }
  engine(on, files)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'switch' })
  expect(files[ROLE_FILE]).toBe('idea new')
  expect((await ui.find({ type: 'Text', text: /idea/ }))?.text).toBe('💡 idea')
  await ui.press({ key: 'switch' })
  expect(files[ROLE_FILE]).toBe('build new')
  await ui.unmount()
})

test('the row counts uncommitted files', async ($, on) => {
  engine(on, { '/app/project/status.md': '# Status\n' }, ' M src/a.js\n?? src/b.js\n')
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /uncommitted/ }))?.text.trim()).toBe('· 2 uncommitted')
  await ui.unmount()
})

test('the save button asks Claude to write down the progress and keeps the role', async ($, on) => {
  const files: Record<string, string> = { '/app/project/status.md': STATUS, [ROLE_FILE]: 'idea' }
  engine(on, files)
  const sent: string[] = []
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'save' })
  expect(sent.length).toBe(1)
  expect(sent[0]).toMatch(/## In progress/)
  expect(files['/data/saved/%2Fapp']).toBe('idea')
  await ui.unmount()
})

test('there is no button while Claude works', async ($, on) => {
  engine(on, { '/app/project/status.md': STATUS, [ROLE_FILE]: 'idea' })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: true } })
  expect((await ui.find({ type: 'Text', text: /idea/ }))?.text).toBe('💡 idea')
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('a project without the layout gets no row', async ($, on) => {
  engine(on, {})
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /build|idea/ })).toBe(undefined)
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('localized headings and malformed rows match session startup', async ($, on) => {
  const status = '## Açık işler\r\n- [ ] [Search](./briefs/search.md)\r\n- [x] [Done](briefs/old.md)\r\n- [ ] [Broken](briefs/b.md\r\n## Sorular\r\n- [ ] [Limit](../docs/questions/limit.md)\r\n'
  engine(on, { '/app/project/status.md': status })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const open = await ui.find({ type: 'Text', text: /open/ })
  expect(open?.text.trim()).toBe('· open brief: Search · open question: Limit')
  await ui.unmount()
})

// tests/status.test.js gives the same rows to the readers in core/.
test('the row lists the same open briefs as session start', async ($, on) => {
  const files: Record<string, string> = {}
  engine(on, files)
  for (const example of examples) {
    files['/app/project/status.md'] = `# Status\n\n## Open briefs\n${example.row}\n`
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    const open = await ui.find({ type: 'Text', text: /open brief/ })
    expect(open?.text.trim()).toBe(example.title ? `· open brief: ${example.title}` : undefined)
    await ui.unmount()
  }
})
