// `melzin skills install` and `melzin skills uninstall`: Melzin's agent skill, which teaches an AI
// agent to design views with Melzin, in the folders agents read skills from (see skills.ts). It needs
// no server and no browser.

import { homedir } from 'node:os'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { AGENT_NAMES, AGENTS, installSkills, LOCK_FILE, uninstallSkills, type Agent, type SkillResult } from '../skills.ts'
import { VERSION } from '../package.ts'
import { parseCommand, SHARED, UsageError } from './args.ts'
import { list } from './text.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin skills install [options]
       melzin skills uninstall [options]

Installs Melzin's skill for AI agents, which teaches an agent to design views with Melzin: the three
stages, the stories, the isolation rules, the commands and the hosts. It goes in the project's
.claude/skills, for Claude Code, and .agents/skills, for Codex and other agents. Commit them, so
everyone working on the project gets the skill, and start a new agent session to load it.

Run it again after upgrading Melzin, and it updates the skill, unless the copy was changed: a
${LOCK_FILE} beside each SKILL.md records what was installed, so a copy someone edited is kept.
Commit the lock with the skill. --force replaces the copy anyway.

Options:
  -a, --agent <name>  claude (.claude/skills), agents (.agents/skills), or all (default)
  -g, --global        in your home folder (~/.claude/skills, ~/.agents/skills), for every project
  -d, --dir <path>    the project's root (default: the current folder)
  -f, --force         replace a copy that was changed, or that has no lock to say
      --json          what it did, as JSON
  -h, --help          print this help`

const OPTIONS = {
  agent: { type: 'string', short: 'a' },
  global: { type: 'boolean', short: 'g' },
  dir: { type: 'string', short: 'd' },
  force: { type: 'boolean', short: 'f' },
  json: SHARED.json,
  help: SHARED.help,
} as const

const ACTIONS = ['install', 'uninstall'] as const
type Action = (typeof ACTIONS)[number]

export const command: Command = {
  name: 'skills',
  summary: "installs Melzin's skill for AI agents, in .claude/skills and .agents/skills",
  help: HELP,
  run: (argv, context) =>
    exitCode('skills', context, async () => {
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      const [action, ...rest] = positionals
      if (action === undefined) throw new UsageError('say what to do: melzin skills install, or melzin skills uninstall')
      if (!isAction(action)) throw new UsageError(`'${action}' isn't something it does: it takes install or uninstall`)
      if (rest.length > 0) throw new UsageError(`it takes nothing after ${action}, and got '${rest[0]}'`)
      if (values.global && values.dir !== undefined) throw new UsageError('--global and --dir both say where the skill goes: give one of them')
      if (action === 'uninstall' && values.force) throw new UsageError('--force is for install: uninstall removes the skill whatever its copy holds')
      const agents = agentsOption(values.agent)
      const home = homeOf(context.env)
      const into = values.global ? home : resolve(context.cwd, values.dir ?? '.')
      const results = action === 'install' ? await installSkills({ into, agents, force: values.force === true }) : await uninstallSkills({ into, agents })
      context.out(values.json ? JSON.stringify({ skills: results }, null, 2) : formatSkills(action, results, { cwd: context.cwd, home }))
      return EXIT.ok
    }),
}

function isAction(name: string): name is Action {
  return (ACTIONS as readonly string[]).includes(name)
}

/** --agent's value: the agents it names, all of them by default. */
export function agentsOption(value: string | undefined): Agent[] {
  if (value === undefined || value === 'all') return AGENT_NAMES
  if (Object.hasOwn(AGENTS, value)) return [value as Agent]
  throw new UsageError(`--agent is ${list([...AGENT_NAMES, 'all'].map((name) => `'${name}'`), 'or')}, and '${value}' isn't one`)
}

/** The home folder, as the environment says it: where --global puts the skills. */
function homeOf(env: Readonly<Record<string, string | undefined>>): string {
  return (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || homedir()
}

/** What each result says after its folder. */
function said(result: SkillResult): string {
  switch (result.status) {
    case 'installed':
      return 'installed'
    case 'updated':
      return 'updated'
    case 'unchanged':
      return 'up to date'
    case 'removed':
      return 'removed'
    case 'absent':
      return 'not installed'
    case 'kept':
      if (result.reason === 'edited') return 'kept, as it was changed since Melzin installed it: --force replaces it'
      if (result.reason === 'newer') return `kept, as Melzin ${result.by} installed it, which is newer than this one (${VERSION}): --force replaces it`
      return `kept, as it has no ${LOCK_FILE} to say whether it was changed: if it wasn't, --force replaces it`
  }
}

/**
 * What install or uninstall did, a line per copy, by its folder from `cwd` (or `~/`), and what to do
 * next once a copy is new:
 *
 *   .claude/skills/melzin: installed
 *   .agents/skills/melzin: installed
 */
export function formatSkills(action: Action, results: readonly SkillResult[], where: { cwd: string; home: string }): string {
  const lines = results.map((result) => `${shown(result.path, where)}: ${said(result)}`)
  if (action === 'install' && results.some(({ status }) => status === 'installed' || status === 'updated')) {
    lines.push('', `Start a new agent session to load it. Commit the skill's folders, with the ${LOCK_FILE} in each.`)
  }
  return lines.join('\n')
}

/** A folder as the person running the command would write it: from the cwd, from ~/, or whole. */
function shown(path: string, { cwd, home }: { cwd: string; home: string }): string {
  for (const [base, prefix] of [
    [cwd, ''],
    [home, `~${sep}`],
  ] as const) {
    const from = relative(base, path)
    if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return `${prefix}${from}`
  }
  return path
}
