/** A problem with the project or its config that the command reports in one line, with no stack. */
export class MelzinError extends Error {
  override name = 'MelzinError'
}
