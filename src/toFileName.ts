import { isAbsolute, normalize, resolve, sep } from 'node:path'
import { documentURIToFileName } from './documentUri'
import type { DocumentIdentifier } from './program'

const toForwardSlashes = (fileName: string) => fileName.split(sep).join('/')

/**
 * POSIX normalization collapses a leading `//` into `/`, which would drop the host of a
 * `file://server/...` URI (TypeScript keeps `//server/...`). Restore the second slash
 * when the input had exactly two leading slashes and normalization removed it.
 */
const keepDoubleSlashPrefix = (before: string, after: string) =>
  before.startsWith('//') && !before.startsWith('///') && !after.startsWith('//')
    ? `/${after}`
    : after

/** Turns a file name or document URI into an absolute file name with forward slashes, as TypeScript 7.1 reports it. */
export const toFileName = (file: DocumentIdentifier, currentDirectory: string) => {
  const fileName = typeof file === 'string' ? file : documentURIToFileName(file.uri)
  // Names starting with `^/` are virtual, not disk paths, so they are left as they are.
  if (fileName.startsWith('^/')) return toForwardSlashes(fileName)
  return isAbsolute(fileName)
    ? keepDoubleSlashPrefix(fileName, toForwardSlashes(normalize(fileName)))
    : toForwardSlashes(resolve(currentDirectory, fileName))
}
