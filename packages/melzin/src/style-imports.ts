// What stylesheets import: an @import or a @use, and what Tailwind's Vite plugin reads for an @reference or a @plugin.
// Vite finds these with resolvers of their own, which it makes as it first needs them, and not with the plugins'
// `resolveId`. They know no directions, and once they've found no file they say so for good: a stylesheet written after
// another looked for it wouldn't be found until Melzin starts again. So Melzin has them made anew as files come and go,
// keeps what they missed to look for it again, and has a stylesheet of a direction's find what it will in its place.
//
// And it has Tailwind's Vite plugin tell of a mistake in styles each time they're asked for. It tells the first page that
// asks, and gives the others what it made of them before the mistake, so a check would pass.

import { statSync } from 'node:fs'
import { basename, dirname, isAbsolute } from 'node:path'
import { normalizePath, type Plugin, type ResolvedConfig } from 'vite'
import { importerIn, resolveInDirection } from './direction-imports.ts'
import { fromRoot } from './stories.ts'

/** The one of the plugins of Tailwind's Vite plugin that compiles the styles. */
const TAILWIND = '@tailwindcss/vite:generate:serve'

export interface StyleImports {
  plugin: Plugin
  /** Whether a stylesheet looked for a file that came since, and missed it. Those that missed it weren't compiled. */
  foundMissed(file: string): Promise<boolean>
}

/** `roots`: as directionPlugin takes them. */
export function styleImports(roots: readonly string[]): StyleImports {
  /** How many files have come or gone: what a resolver from before says may no longer be so. */
  let moves = 0
  /** What was missed, each by its name and who looked for it, with how to look again. Sass misses most of what it finds then: it looks for an alias as a path first. */
  const missed = new Map<string, { name: string; look: () => Promise<string | undefined> }>()

  /** Makes a resolver as Vite does, by `create`, which stays up to date and knows the directions. */
  const upToDate = (create: () => ReturnType<ResolvedConfig['createResolver']>): ReturnType<ResolvedConfig['createResolver']> => {
    let [resolver, madeAt] = [create(), moves]
    return async (name, importer, aliasOnly, ssr) => {
      const resolve = (name: string, from: string | undefined) => {
        if (madeAt !== moves) [resolver, madeAt] = [create(), moves]
        return resolver(name, from, aliasOnly, ssr)
      }
      const look = async () => {
        const direction = importer === undefined ? undefined : importerIn(normalizePath(importer), roots)
        if (direction === undefined) return resolve(name, importer)
        // Sass first gives a name by where it leads from the stylesheet that has it, as if the one that it compiles had it:
        // from one of the project's, it's the project's
        if (isAbsolute(name) && fromRoot(direction.root, normalizePath(name)) !== undefined) return resolve(name, importer)
        const found = await resolveInDirection(name, direction, async (name, from) => {
          const id = (await resolve(name, from)) ?? (aliasOnly === true && isAbsolute(name) && isFile(name) ? name : undefined)
          return id === undefined ? null : { id }
        })
        return found?.id
      }
      const found = await look()
      if (found === undefined && aliasOnly !== true) missed.set(`${name} ${importer}`, { name, look })
      return found
    }
  }

  return {
    plugin: {
      name: 'melzin:style-imports',
      enforce: 'pre',
      configResolved(config) {
        const create = config.createResolver.bind(config)
        // Vite leaves it open to this, as for the plugins of other tools: it's read-only for the types alone
        Object.assign(config, { createResolver: ((options) => upToDate(() => create(options))) satisfies typeof create })
        for (const plugin of config.plugins) if (plugin.name === TAILWIND) startAfresh(plugin)
      },
      watchChange(_file, { event }) {
        if (event !== 'update') moves++
      },
    },
    async foundMissed(file) {
      const found = await Promise.all([...missed].map(async ([key, { name, look }]) => canBeAt(name, file) && (await look()) !== undefined && missed.delete(key)))
      return found.includes(true)
    },
  }
}

/**
 * Has Tailwind compile from the start the styles that it failed to, each time. It keeps what it made of a module's styles by
 * the module's id, so it's given another for them, of which it has made nothing.
 */
function startAfresh({ transform }: Plugin): void {
  if (typeof transform !== 'object') return
  const { handler } = transform
  /** By the id of each module that failed: which of those given for it is used now, and which had its styles compiled last. 0 is its own. */
  const given = new Map<string, { used: number; compiled: number }>()
  transform.handler = async function (code, id, options) {
    const ids = given.get(id) ?? { used: 0, compiled: 0 }
    const compile = async (code: string, which: number) => handler.call(this, code, which === 0 ? id : id.replace(/\?|$/, (query) => `?failed=${which}${query && '&'}`), options)
    try {
      const styles = await compile(code, ids.used)
      // With no styles in them, it lets go of what it made before, which would fill the memory of a server that runs for long
      if (ids.compiled !== ids.used) await compile('', ids.compiled).catch(() => {})
      ids.compiled = ids.used
      return styles
    } catch (error) {
      if (ids.compiled === ids.used) given.set(id, { ...ids, used: ids.used + 1 })
      throw error
    }
  }
}

/** Whether a stylesheet can have looked for a file by this name: a path has the file's in it, or, for a folder's index, the folder's. An alias or a package can lead to any. */
function canBeAt(name: string, file: string): boolean {
  if (!/^(?:\.{1,2}(?:\/|$)|file:)/.test(name) && !isAbsolute(name)) return true
  const nameOf = (path: string) => basename(path).replace(/^_/, '').split('.')[0]
  return ['', nameOf(file), nameOf(dirname(file))].includes(nameOf(name))
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true
}
