// A browser to make pictures in out of sight (headless): an installed Chrome, Chromium or Edge, else
// Firefox. MELZIN_BROWSER names another (a path or a command) or, set to "none", turns this off.
// Nothing is downloaded: the browser only opens a page of Melzin's server, which does the work as it
// would in any browser.

import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { connectPipe, type Cdp } from './cdp.ts'

/** A browser found: where it is, what it's called, and its engine. */
export interface FoundBrowser {
  path: string
  name: string
  engine: 'chromium' | 'firefox'
}

interface Family {
  name: string
  engine: FoundBrowser['engine']
  commands: string[]
  mac: string[]
  windows: string[]
}

const FAMILIES: Family[] = [
  {
    name: 'Google Chrome',
    engine: 'chromium',
    commands: ['google-chrome', 'google-chrome-stable', 'chrome'],
    mac: ['Google Chrome.app/Contents/MacOS/Google Chrome'],
    windows: ['Google\\Chrome\\Application\\chrome.exe'],
  },
  {
    name: 'Chromium',
    engine: 'chromium',
    commands: ['chromium', 'chromium-browser'],
    mac: ['Chromium.app/Contents/MacOS/Chromium'],
    windows: ['Chromium\\Application\\chrome.exe'],
  },
  {
    name: 'Microsoft Edge',
    engine: 'chromium',
    commands: ['microsoft-edge', 'microsoft-edge-stable', 'msedge'],
    mac: ['Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    windows: ['Microsoft\\Edge\\Application\\msedge.exe'],
  },
  {
    name: 'Firefox',
    engine: 'firefox',
    commands: ['firefox', 'firefox-esr'],
    mac: ['Firefox.app/Contents/MacOS/firefox'],
    windows: ['Mozilla Firefox\\firefox.exe'],
  },
]

/** How long a browser has to quit when asked, before it's made to. */
const QUIT_MS = 5000
/** How long Chromium's other processes go on writing in its profile after it quits. */
const AFTER_QUIT_MS = 100
/** Profiles in the temporary folder: melzin-browser-…, with the id of the process that opened it. */
const PROFILE_PREFIX = 'melzin-browser-'
const OWNER_FILE = 'melzin-owner'
/** A profile without its owner file (removed, then written in again by a browser quitting) this old is left over. */
const LEFT_MS = 10 * 60 * 1000

type Env = Record<string, string | undefined>

function isExecutable(file: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(file).isFile()) return false
    if (platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** A command as found on the PATH: its full path, or null. */
function onPath(command: string, env: Env, platform: NodeJS.Platform): string | null {
  const extensions = platform === 'win32' ? ['', ...(env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)] : ['']
  for (const folder of (env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':')) {
    if (!folder) continue
    for (const extension of extensions) {
      const file = join(folder, command + extension)
      if (isExecutable(file, platform)) return file
    }
  }
  return null
}

/** Where browsers install themselves, outside the PATH. */
function installed(family: Family, env: Env, platform: NodeJS.Platform): string[] {
  if (platform === 'darwin') return family.mac.flatMap((app) => ['/Applications', join(homedir(), 'Applications')].map((folder) => join(folder, app)))
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((root): root is string => Boolean(root))
    return family.windows.flatMap((exe) => roots.map((root) => `${root}\\${exe}`))
  }
  return []
}

/**
 * The browser to make pictures in out of sight, or null when there's none, or MELZIN_BROWSER says
 * "none" or names one that isn't there.
 */
export function findBrowser({ env = process.env, platform = process.platform }: { env?: Env; platform?: NodeJS.Platform } = {}): FoundBrowser | null {
  const named = env.MELZIN_BROWSER?.trim()
  if (named) {
    if (/^(none|off|false|0)$/i.test(named)) return null
    const file = /[\\/]/.test(named) ? (isExecutable(named, platform) ? resolve(named) : null) : onPath(named, env, platform)
    if (file === null) return null
    const family = FAMILIES.find((candidate) => candidate.commands.includes(basename(file).toLowerCase().replace(/\.exe$/, '')))
    return { path: file, name: family?.name ?? basename(file), engine: family?.engine ?? (/firefox/i.test(file) ? 'firefox' : 'chromium') }
  }
  for (const family of FAMILIES) {
    for (const command of family.commands) {
      const file = onPath(command, env, platform)
      if (file !== null) return { path: file, name: family.name, engine: family.engine }
    }
    const file = installed(family, env, platform).find((candidate) => isExecutable(candidate, platform))
    if (file !== undefined) return { path: file, name: family.name, engine: family.engine }
  }
  return null
}

// Firefox in a new profile would check whether it's the default browser, show its welcome pages
// and send reports; none of that is wanted out of sight.
const FIREFOX_PREFS = [
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("browser.startup.homepage_override.mstone", "ignore");',
  'user_pref("browser.aboutwelcome.enabled", false);',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
  'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
  'user_pref("app.update.auto", false);',
].join('\n')

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM' // someone else's
  }
}

/**
 * Removes the profiles left in the temporary folder by browsers whose Melzin is gone (stopped while
 * its browser ran, before it could remove it), and by browsers that wrote in theirs again as they
 * quit. Others' profiles, and the ones in use, stay.
 */
export function removeLeftProfiles(): void {
  let names: string[] = []
  try {
    names = readdirSync(tmpdir()).filter((name) => name.startsWith(PROFILE_PREFIX))
  } catch {
    return
  }
  for (const name of names) {
    const folder = join(tmpdir(), name)
    try {
      let owner: number | null = null
      try {
        owner = Number(readFileSync(join(folder, OWNER_FILE), 'utf8'))
      } catch {
        // No owner: removed once, and written in again
      }
      const left = owner ? !isAlive(owner) : Date.now() - statSync(folder).mtimeMs > LEFT_MS
      if (left) rmSync(folder, { recursive: true, force: true })
    } catch {
      // Someone else's, or gone meanwhile
    }
  }
}

/** A browser opened out of sight. */
export interface RunningBrowser {
  /** Its end, and how it ended. */
  exited: Promise<{ code?: number | null; signal?: NodeJS.Signals | null; error?: Error }>
  /** Its DevTools protocol, for Chromium; null for Firefox. */
  cdp: Cdp | null
  /** Quits it, and removes its profile. */
  close(): Promise<void>
}

/**
 * Opens `url` in the browser, out of sight, with a profile of its own (a temporary folder, so it
 * shares nothing with the person's browser). It quits with this process too: Chromium even when this
 * process is killed outright, as it quits once its pipe from it closes.
 */
export function launchBrowser(browser: FoundBrowser, url: string): RunningBrowser {
  removeLeftProfiles()
  const profile = mkdtempSync(join(tmpdir(), PROFILE_PREFIX))
  writeFileSync(join(profile, OWNER_FILE), String(process.pid))
  let child: ChildProcess
  if (browser.engine === 'firefox') {
    writeFileSync(join(profile, 'user.js'), `${FIREFOX_PREFS}\n`)
    child = spawn(browser.path, ['--headless', '--no-remote', '--profile', profile, url], { stdio: 'ignore' })
  } else {
    const args = [
      '--headless=new',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      '--mute-audio',
      '--remote-debugging-pipe',
      // As root (a container, CI), Chromium won't start in its sandbox
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      url,
    ]
    // fd 3 and 4: its DevTools protocol, for pictures
    child = spawn(browser.path, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  }
  const pipeIn = child.stdio[3] as Writable | null | undefined
  const pipeOut = child.stdio[4] as Readable | null | undefined
  const cdp = pipeIn && pipeOut ? connectPipe(pipeIn, pipeOut) : null
  // A page stops at its alert(), confirm() or prompt() until someone answers, and out of sight nobody does: it's told
  // no. Chromium says that one opened in a tab whose Page domain is enabled.
  cdp?.on(({ method, sessionId }) => {
    if (method === 'Page.javascriptDialogOpening') cdp.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {})
  })
  const exited = new Promise<{ code?: number | null; signal?: NodeJS.Signals | null; error?: Error }>((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }))
    child.once('error', (error) => resolve({ error }))
  })
  const kill = () => {
    try {
      child.kill()
    } catch {
      // gone already
    }
  }
  process.on('exit', kill)
  let closing: Promise<void> | null = null
  return {
    exited,
    cdp,
    close() {
      closing ??= (async () => {
        process.off('exit', kill)
        cdp?.close()
        const running = () => child.exitCode === null && child.signalCode === null && child.pid !== undefined
        // Whether it quit within ms (the timer goes once it has: left running, it would keep this process up)
        const quits = (ms: number) =>
          new Promise<boolean>((resolve) => {
            const timer = setTimeout(resolve, ms, false)
            void exited.then(() => {
              clearTimeout(timer)
              resolve(true)
            })
          })
        if (running()) {
          kill()
          if (!(await quits(QUIT_MS)) && running()) {
            child.kill('SIGKILL')
            await quits(QUIT_MS)
          }
          await new Promise((resolve) => setTimeout(resolve, AFTER_QUIT_MS))
        }
        try {
          rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        } catch {
          // Still in use: removed when the next browser opens (removeLeftProfiles)
        }
      })()
      return closing
    },
  }
}
