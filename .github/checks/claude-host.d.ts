// CI checks only the host surface used by the status row. Keep this outside
// the plugin's type roots. The real CLI runs the same TSX files separately.
declare function h(component: unknown, props: unknown, ...children: unknown[]): unknown
declare class TextEncoder { encode(input: string): Uint8Array }
declare const crypto: { subtle: { digest(name: string, data: Uint8Array): Promise<ArrayBuffer> } }

declare module 'claude-code' {
  type State = PluginState['double-agent']
  type Render = { props: { hasSurvey: boolean; isWorking: boolean } }
  type Element<P> = (props: P) => unknown
  type Components = {
    Box: Element<{ flexShrink?: number; flexDirection?: 'column' }>
    Text: Element<{ bold?: boolean; dimColor?: boolean; wrap?: 'truncate-end' | 'wrap'; color?: 'yellow' }>
    Button: Element<{ key: string; label: string; onPress(): Promise<void> }>
  }
  export interface EngineInterface {
    session: { id(): Promise<string> }
    fs: { read(path: string): Promise<string>; write(path: string, text: string): Promise<void> }
    process: {
      hookEnv(): Promise<Record<string, string>>
      run(args: string[], options: { cwd: string }): Promise<{ exitCode: number; stdout: string }>
    }
    ui: { resolve(event: Render): Components }
    prompt: { submit(input: { text: string; consent: string }): Promise<unknown> }
  }
  export function atom<K extends keyof State>(id: { plugin: 'double-agent'; key: K }, initial: State[K]): K
  export function read<K extends keyof State>($: EngineInterface, key: K): Promise<State[K]>
  export function update<K extends keyof State>($: EngineInterface, key: K, change: () => State[K]): Promise<void>

  type Events = {
    'session.start': { cwd: string }
    'classic.SessionStart': unknown
    'classic.PostToolUse': { tool_name: string }
    'turn.start': { turnId: string }
    'turn.complete': unknown
    'prompt.submit': { text: string }
  }
  type Hook<E> = ($: EngineInterface, event: E, next: (event: E) => Promise<unknown>) => unknown
  export interface On {
    <K extends keyof Events>(name: K, handler: Hook<Events[K]>): void
    (name: 'ui.render', filter: { component: 'AbovePrompt' }, handler: Hook<Render>): void
  }
  export type Register = (on: On) => void
}

declare module 'claude-code/testing' {
  import type { On } from 'claude-code'
  interface TestHost {
    session: { start(input: { cwd: string; surface: string; isInteractive: boolean }): Promise<unknown> }
    turn: {
      start(input: { text: string; turnId: string }): Promise<unknown>
      complete(input: { answer: string; durationMs: number; isAborted: boolean; turnId: string; reason: string }): Promise<unknown>
    }
    ui: {
      mount(input: { plugin: string; component: 'AbovePrompt'; surface: string; props: { isWorking: boolean; hasSurvey: boolean } }): Promise<{
        find(query: { type?: 'Text' | 'Button'; text?: RegExp; key?: string }): Promise<{ text: string } | undefined>
        press(query: { key: string }): Promise<void>
        unmount(): Promise<void>
      }>
    }
  }
  export function test(name: string, run: ($: TestHost, on: On) => Promise<void>): void
  export function expect(value: unknown): {
    toBe(expected: unknown): void
    toMatch(pattern: RegExp): void
    toBeTruthy(): void
    toBeFalsy(): void
  }
}
