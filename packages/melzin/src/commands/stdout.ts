// stdout carries a command's result alone, as text or as JSON with --json, which has to parse. A Melzin
// that a command starts for itself runs the project's code in the command's process, and a Vite plugin
// can print on stdout there, as daisyUI's banner does when Tailwind loads it for a frame's stylesheet.
// So while one runs, what's printed on stdout goes to stderr (stdoutToStderr), and the command's result
// goes out on stdout all the same (toStdout).

import { Console } from 'node:console'

/** process.stdout's own write, kept before anything replaces it. */
const write = process.stdout.write.bind(process.stdout)

/**
 * The console's methods that print on stdout, and those that keep a count, a timer or a group with
 * them, so each pair stays on one console. Node's console writes through process.stdout.write, but
 * Bun's writes apart from it, so these are replaced too.
 */
const PRINTS = ['log', 'info', 'debug', 'dir', 'dirxml', 'table', 'group', 'groupCollapsed', 'groupEnd', 'count', 'countReset', 'time', 'timeLog', 'timeEnd'] as const

/** How many callers send stdout to stderr now, and how to put it back once none does. */
let holders = 0
let putBack: (() => void) | undefined

/** Writes on stdout, even while what's printed there goes to stderr. */
export function toStdout(text: string): void {
  write(text)
}

/**
 * Sends what's printed on stdout, by process.stdout.write or the console, to stderr, until the
 * function it returns is called. Calls can overlap: stdout comes back once the last one is done.
 */
export function stdoutToStderr(): () => void {
  if (holders++ === 0) {
    const ownWrite = process.stdout.write
    const own = PRINTS.map((name) => [name, console[name]] as const)
    const stderr = new Console({ stdout: process.stderr, stderr: process.stderr })
    process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write
    for (const name of PRINTS) (console as unknown as Record<string, unknown>)[name] = stderr[name].bind(stderr)
    putBack = () => {
      process.stdout.write = ownWrite
      for (const [name, method] of own) (console as unknown as Record<string, unknown>)[name] = method
    }
  }
  let done = false
  return () => {
    if (done) return
    done = true
    if (--holders === 0) putBack?.()
  }
}
