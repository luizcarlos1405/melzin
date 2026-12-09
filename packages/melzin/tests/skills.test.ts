// Melzin's agent skill, and `melzin skills install`: the skill the package ships (a SKILL.md named after
// its folder, whose links all lead somewhere), what install decides for a copy that's there already,
// and what it does to the files: a lock beside each copy, an update for one nobody changed, and the
// copy kept when someone did.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { formatSkills } from '../src/commands/skills.ts'
import { VERSION } from '../src/package.ts'
import { decide, filesOf, installSkills, isNewer, LOCK_FILE, readLock, sameFiles, SKILLS_DIR, uninstallSkills, type Files } from '../src/skills.ts'
import { runCli } from './helpers.ts'

const SKILL = join(SKILLS_DIR, 'melzin')

/** A path in a command's words, with this system's separator: .claude/skills/melzin, or .claude\\skills\\melzin. */
const native = (path: string) => path.replaceAll('/', sep)

/** The files of a skill folder, read: by their paths in it, the lock left out. */
async function contents(folder: string): Promise<Record<string, string>> {
  const files = await filesOf(folder)
  return Object.fromEntries(await Promise.all(Object.keys(files).map(async (name) => [name, await readFile(join(folder, name), 'utf8')] as const)))
}

/** The headings of a Markdown file, as the anchors GitHub gives them: "## Svelte 5" is #svelte-5. */
function anchors(markdown: string): string[] {
  return [...markdown.matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
    heading!
      .toLowerCase()
      .replace(/[^\w\- ]/g, '')
      .replace(/ /g, '-'),
  )
}

describe('the skill', () => {
  test('is a SKILL.md named after its folder, with a description an agent can choose it by', async () => {
    expect((await readdir(SKILLS_DIR)).sort()).toEqual(['melzin'])
    const skill = await readFile(join(SKILL, 'SKILL.md'), 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1]
    expect(frontmatter).toBeDefined()
    const fields = Object.fromEntries(frontmatter!.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]))
    expect(Object.keys(fields).sort()).toEqual(['description', 'name'])
    // The Agent Skills format: a name of lowercase words and dashes, its folder's, and a description of at most 1024 characters
    expect(fields.name).toBe('melzin')
    expect(fields.description!.length).toBeGreaterThan(200)
    expect(fields.description!.length).toBeLessThanOrEqual(1024)
    // Under 500 lines, so an agent reads it whole: the rest is in the files it links to
    expect(skill.split('\n').length).toBeLessThan(500)
  })

  test('links to each of its files, and every link leads to a file or a heading', async () => {
    const files = Object.keys(await filesOf(SKILL))
    const skill = await readFile(join(SKILL, 'SKILL.md'), 'utf8')
    for (const file of files.filter((name) => name !== 'SKILL.md')) expect(skill).toContain(`](${file})`)
    for (const file of files) {
      const markdown = await readFile(join(SKILL, file), 'utf8')
      for (const [, target] of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^https?:/.test(target!)) continue
        const [path, anchor] = target!.split('#')
        const linked = path === '' ? file : join(dirname(file), path!)
        expect(files).toContain(linked)
        if (anchor !== undefined) expect(anchors(await readFile(join(SKILL, linked), 'utf8'))).toContain(anchor)
      }
    }
  })
})

describe('what install does with a copy', () => {
  const bundled: Files = { 'SKILL.md': 'b', 'references/rules.md': 'r' }
  const old: Files = { 'SKILL.md': 'a', 'references/rules.md': 'r' }

  test('installs where there is none, and leaves one with the same files as it is', () => {
    expect(decide(undefined, bundled, '0.3.0')).toEqual({ action: 'install' })
    expect(decide({ files: bundled, lock: { melzin: '0.3.0', files: bundled } }, bundled, '0.3.0')).toEqual({ action: 'none', lock: false })
    // An older Melzin's lock that says the same files stays: the lock changes only with the files
    expect(decide({ files: bundled, lock: { melzin: '0.2.0', files: bundled } }, bundled, '0.3.0')).toEqual({ action: 'none', lock: false })
    // No lock, or one that says other files: it gets one, so the next upgrade can update it
    expect(decide({ files: bundled }, bundled, '0.3.0')).toEqual({ action: 'none', lock: true })
    expect(decide({ files: bundled, lock: { melzin: '0.2.0', files: old } }, bundled, '0.3.0')).toEqual({ action: 'none', lock: true })
  })

  test('updates a copy nobody changed since an older or the same Melzin installed it', () => {
    expect(decide({ files: old, lock: { melzin: '0.2.0', files: old } }, bundled, '0.3.0')).toEqual({ action: 'update' })
    expect(decide({ files: old, lock: { melzin: '0.3.0', files: old } }, bundled, '0.3.0')).toEqual({ action: 'update' })
  })

  test('keeps a copy that was changed, has no lock, or a newer Melzin installed, unless forced', () => {
    const edited = { files: { ...old, 'notes.md': 'mine' }, lock: { melzin: '0.2.0', files: old } }
    expect(decide(edited, bundled, '0.3.0')).toEqual({ action: 'keep', reason: 'edited' })
    expect(decide({ files: old }, bundled, '0.3.0')).toEqual({ action: 'keep', reason: 'unrecorded' })
    expect(decide({ files: old, lock: { melzin: '0.10.0', files: old } }, bundled, '0.9.1')).toEqual({ action: 'keep', reason: 'newer' })
    for (const copy of [edited, { files: old }, { files: old, lock: { melzin: '0.10.0', files: old } }]) {
      expect(decide(copy, bundled, '0.9.1', true)).toEqual({ action: 'update' })
    }
  })

  test('compares files and versions', () => {
    expect(sameFiles(bundled, { 'references/rules.md': 'r', 'SKILL.md': 'b' })).toBe(true)
    expect(sameFiles(bundled, old)).toBe(false)
    expect(sameFiles(bundled, { 'SKILL.md': 'b' })).toBe(false)
    expect(sameFiles({ 'SKILL.md': 'b', 'a.md': 'r' }, bundled)).toBe(false)
    expect([isNewer('0.10.0', '0.9.1'), isNewer('1.0.0', '0.99.99'), isNewer('0.3.0', '0.3.0'), isNewer('0.3.0-beta.1', '0.3.0'), isNewer('0.2.9', '0.3.0')]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('melzin skills', () => {
  let tmp: string
  let project: string
  let home: string

  beforeEach(async () => {
    tmp = await realpath(await mkdtemp(join(tmpdir(), 'melzin-skills-')))
    project = join(tmp, 'project')
    home = join(tmp, 'home')
    await mkdir(project)
    await mkdir(home)
  })

  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true })
  })

  /** Another Melzin's skills, at `version`: this package's, with a line added to SKILL.md. */
  async function release(version: string, line = 'A line from another release.') {
    const from = join(tmp, `release-${version}`)
    await cp(SKILLS_DIR, from, { recursive: true })
    await writeFile(join(from, 'melzin', 'SKILL.md'), `${await readFile(join(from, 'melzin', 'SKILL.md'), 'utf8')}\n${line}\n`)
    return { from, version }
  }

  /** `melzin skills …` in `cwd`, with the test's own home folder, so that no run reaches the real one. */
  const skills = (argv: string[], cwd = project) => runCli(['skills', ...argv], { cwd, env: { HOME: home, USERPROFILE: home } })

  const claude = () => join(project, '.claude', 'skills', 'melzin')
  const statuses = async (promise: ReturnType<typeof installSkills>) => (await promise).map(({ status, reason }) => (reason === undefined ? status : `${status}: ${reason}`))

  test('installs the skill for every agent, with a lock of what it wrote, and does nothing when run again', async () => {
    expect(await installSkills({ into: project })).toEqual([
      { skill: 'melzin', agent: 'claude', path: claude(), status: 'installed' },
      { skill: 'melzin', agent: 'agents', path: join(project, '.agents', 'skills', 'melzin'), status: 'installed' },
    ])
    for (const folder of [claude(), join(project, '.agents', 'skills', 'melzin')]) expect(await contents(folder)).toEqual(await contents(SKILL))
    const skill = await readFile(join(claude(), 'SKILL.md'))
    const lock = await readFile(join(claude(), LOCK_FILE), 'utf8')
    expect(JSON.parse(lock)).toEqual({ melzin: VERSION, files: await filesOf(SKILL) })
    expect(JSON.parse(lock).files['SKILL.md']).toBe(createHash('sha256').update(skill).digest('hex'))
    expect(lock).toEndWith('}\n')

    expect(await statuses(installSkills({ into: project }))).toEqual(['unchanged', 'unchanged'])
    expect(await readFile(join(claude(), LOCK_FILE), 'utf8')).toBe(lock)
  })

  test('installs for the agents asked for', async () => {
    expect(await statuses(installSkills({ into: project, agents: ['claude'] }))).toEqual(['installed'])
    expect(await readdir(project)).toEqual(['.claude'])
  })

  test('an upgrade updates a copy nobody changed, and a copy changed is kept until forced', async () => {
    await installSkills({ into: project })
    await writeFile(join(project, '.agents', 'skills', 'melzin', 'SKILL.md'), 'My own skill.\n')
    const next = await release('999.0.0')
    expect(await statuses(installSkills({ into: project, ...next }))).toEqual(['updated', 'kept: edited'])
    expect(await readFile(join(claude(), 'SKILL.md'), 'utf8')).toContain('A line from another release.')
    expect((await readLock(claude()))?.melzin).toBe('999.0.0')
    expect(await readFile(join(project, '.agents', 'skills', 'melzin', 'SKILL.md'), 'utf8')).toBe('My own skill.\n')

    expect(await statuses(installSkills({ into: project, ...next, force: true }))).toEqual(['unchanged', 'updated'])
    expect(await contents(join(project, '.agents', 'skills', 'melzin'))).toEqual(await contents(join(next.from, 'melzin')))
  })

  test('a file added to a copy, or taken out of it, is a change', async () => {
    await installSkills({ into: project, agents: ['claude'] })
    await writeFile(join(claude(), 'notes.md'), 'Mine.\n')
    expect(await statuses(installSkills({ into: project, agents: ['claude'] }))).toEqual(['kept: edited'])
    expect(await readFile(join(claude(), 'notes.md'), 'utf8')).toBe('Mine.\n')
    await rm(join(claude(), 'notes.md'))
    await rm(join(claude(), 'references'), { recursive: true })
    expect(await statuses(installSkills({ into: project, agents: ['claude'] }))).toEqual(['kept: edited'])
  })

  test("a copy's line endings turned into CRLF, as Git on Windows can, aren't a change", async () => {
    await installSkills({ into: project, agents: ['claude'] })
    const file = join(claude(), 'SKILL.md')
    await writeFile(file, (await readFile(file, 'utf8')).replaceAll('\n', '\r\n'))
    expect(await statuses(installSkills({ into: project, agents: ['claude'], ...(await release('999.0.0')) }))).toEqual(['updated'])
  })

  test('a copy with no lock is kept, as nothing tells it from an edited one, and gets one when it matches', async () => {
    await installSkills({ into: project, agents: ['claude'] })
    await rm(join(claude(), LOCK_FILE))
    expect(await statuses(installSkills({ into: project, agents: ['claude'] }))).toEqual(['unchanged'])
    expect(await readLock(claude())).toEqual({ melzin: VERSION, files: await filesOf(SKILL) })

    await rm(join(claude(), LOCK_FILE))
    const next = await release('999.0.0')
    expect(await statuses(installSkills({ into: project, agents: ['claude'], ...next }))).toEqual(['kept: unrecorded'])
    expect(await statuses(installSkills({ into: project, agents: ['claude'], ...next, force: true }))).toEqual(['updated'])
    // Locked from then on, so the next upgrade updates it without --force
    expect(await statuses(installSkills({ into: project, agents: ['claude'], ...(await release('1000.0.0', 'A later line.')) }))).toEqual(['updated'])
  })

  test('a copy a newer Melzin installed is kept, so an older one never takes it back', async () => {
    await installSkills({ into: project, agents: ['claude'], ...(await release('999.0.0')) })
    const results = await installSkills({ into: project, agents: ['claude'] })
    expect(results).toEqual([{ skill: 'melzin', agent: 'claude', path: claude(), status: 'kept', reason: 'newer', by: '999.0.0' }])
    expect(await readFile(join(claude(), 'SKILL.md'), 'utf8')).toContain('A line from another release.')
    expect(await statuses(installSkills({ into: project, agents: ['claude'], force: true }))).toEqual(['updated'])
    expect(await contents(claude())).toEqual(await contents(SKILL))
  })

  test('a copy that is a link stays one, with the files in the folder it points to', async () => {
    const shared = join(tmp, 'shared', 'melzin')
    await mkdir(dirname(shared), { recursive: true })
    await installSkills({ into: join(tmp, 'shared-root'), agents: ['claude'] })
    await cp(join(tmp, 'shared-root', '.claude', 'skills', 'melzin'), shared, { recursive: true })
    await mkdir(dirname(claude()), { recursive: true })
    await symlink(shared, claude())

    expect(await statuses(installSkills({ into: project, agents: ['claude'], ...(await release('999.0.0')) }))).toEqual(['updated'])
    expect((await lstat(claude())).isSymbolicLink()).toBe(true)
    expect(await readlink(claude())).toBe(shared)
    expect(await readFile(join(shared, 'SKILL.md'), 'utf8')).toContain('A line from another release.')
  })

  test('something that is not a folder where the skill goes is kept until forced', async () => {
    await mkdir(dirname(claude()), { recursive: true })
    await writeFile(claude(), 'not a skill\n')
    expect(await statuses(installSkills({ into: project, agents: ['claude'] }))).toEqual(['kept: unrecorded'])
    expect(await statuses(installSkills({ into: project, agents: ['claude'], force: true }))).toEqual(['updated'])
    expect(await contents(claude())).toEqual(await contents(SKILL))
  })

  test('uninstall removes the copies, changed or not, and leaves other skills and a linked folder alone', async () => {
    await installSkills({ into: project })
    await writeFile(join(claude(), 'notes.md'), 'Mine.\n')
    await mkdir(join(project, '.claude', 'skills', 'other'))
    const linked = join(tmp, 'linked')
    await cp(join(project, '.agents', 'skills', 'melzin'), linked, { recursive: true })
    await rm(join(project, '.agents', 'skills', 'melzin'), { recursive: true })
    await symlink(linked, join(project, '.agents', 'skills', 'melzin'))

    expect(await statuses(uninstallSkills({ into: project }))).toEqual(['removed', 'removed'])
    expect(await readdir(join(project, '.claude', 'skills'))).toEqual(['other'])
    expect(await readdir(join(project, '.agents', 'skills'))).toEqual([])
    expect(await readdir(linked)).toContain('SKILL.md')
    expect(await statuses(uninstallSkills({ into: project }))).toEqual(['absent', 'absent'])
    // A link to a folder that's gone is a copy too
    await symlink(join(tmp, 'gone'), join(project, '.agents', 'skills', 'melzin'))
    expect(await statuses(uninstallSkills({ into: project, agents: ['agents'] }))).toEqual(['removed'])
    expect(await readdir(join(project, '.agents', 'skills'))).toEqual([])
  })

  test('the command installs in the current folder, says what it did, and what to do next', async () => {
    const installed = await skills(['install'])
    expect(installed).toEqual({
      code: 0,
      out: [
        `${native('.claude/skills/melzin')}: installed`,
        `${native('.agents/skills/melzin')}: installed`,
        '',
        `Start a new agent session to load it. Commit the skill's folders, with the ${LOCK_FILE} in each.`,
      ].join('\n'),
      err: '',
    })
    expect(await skills(['install'])).toEqual({
      code: 0,
      out: `${native('.claude/skills/melzin')}: up to date\n${native('.agents/skills/melzin')}: up to date`,
      err: '',
    })
    await writeFile(join(claude(), 'SKILL.md'), 'Mine.\n')
    expect((await skills(['install', '--agent', 'claude'])).out).toBe(
      `${native('.claude/skills/melzin')}: kept, as it was changed since Melzin installed it: --force replaces it`,
    )
    expect((await skills(['install', '-a', 'claude', '-f'])).out).toStartWith(`${native('.claude/skills/melzin')}: updated\n`)
    const agents = native('.agents/skills/melzin')
    expect(await skills(['uninstall', '--agent', 'agents'])).toEqual({ code: 0, out: `${agents}: removed`, err: '' })
    expect(await skills(['uninstall', '--agent', 'agents'])).toEqual({ code: 0, out: `${agents}: not installed`, err: '' })
  })

  test('the command takes a folder, or the home folder, and prints JSON', async () => {
    const elsewhere = await skills(['install', '--dir', 'project', '--json'], tmp)
    expect(elsewhere.code).toBe(0)
    expect(JSON.parse(elsewhere.out)).toEqual({
      skills: [
        { skill: 'melzin', agent: 'claude', path: claude(), status: 'installed' },
        { skill: 'melzin', agent: 'agents', path: join(project, '.agents', 'skills', 'melzin'), status: 'installed' },
      ],
    })
    expect(await skills(['install', '--global', '-a', 'claude'])).toMatchObject({ code: 0, err: '' })
    expect(await contents(join(home, '.claude', 'skills', 'melzin'))).toEqual(await contents(SKILL))
    expect((await skills(['uninstall', '-g'])).out).toBe(
      `${native('~/.claude/skills/melzin')}: removed\n${native('~/.agents/skills/melzin')}: not installed`,
    )
  })

  test("the command says what's wrong with its arguments", async () => {
    const wrong = async (...argv: string[]) => {
      const result = await skills(argv)
      expect(result.code).toBe(2)
      expect(result.out).toBe('')
      return result.err
    }
    expect(await wrong()).toBe('melzin skills: say what to do: melzin skills install, or melzin skills uninstall (melzin skills --help)')
    expect(await wrong('add')).toBe("melzin skills: 'add' isn't something it does: it takes install or uninstall (melzin skills --help)")
    expect(await wrong('install', 'now')).toBe("melzin skills: it takes nothing after install, and got 'now' (melzin skills --help)")
    expect(await wrong('install', '--agent', 'cursor')).toBe(
      "melzin skills: --agent is 'claude', 'agents' or 'all', and 'cursor' isn't one (melzin skills --help)",
    )
    expect(await wrong('install', '--global', '--dir', '.')).toBe('melzin skills: --global and --dir both say where the skill goes: give one of them (melzin skills --help)')
    expect(await wrong('uninstall', '--force')).toBe(
      'melzin skills: --force is for install: uninstall removes the skill whatever its copy holds (melzin skills --help)',
    )
    expect(await readdir(project)).toEqual([])
    expect(await readdir(home)).toEqual([])
  })

  test('says why a copy was kept, and names a folder outside the current one and the home folder whole', () => {
    const where = { cwd: project, home }
    const result = (path: string, reason: 'edited' | 'unrecorded' | 'newer') => ({ skill: 'melzin', agent: 'claude' as const, path, status: 'kept' as const, reason, ...(reason === 'newer' ? { by: '9.0.0' } : {}) })
    expect(formatSkills('install', [result(claude(), 'unrecorded'), result(join(tmp, 'x', 'melzin'), 'newer')], where).split('\n')).toEqual([
      `${native('.claude/skills/melzin')}: kept, as it has no ${LOCK_FILE} to say whether it was changed: if it wasn't, --force replaces it`,
      `${join(tmp, 'x', 'melzin')}: kept, as Melzin 9.0.0 installed it, which is newer than this one (${VERSION}): --force replaces it`,
    ])
  })
})
