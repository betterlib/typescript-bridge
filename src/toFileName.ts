import { isAbsolute, normalize, resolve, sep } from 'node:path'
import { documentURIToFileName } from './documentUri'
import type { DocumentIdentifier } from './program'

const toForwardSlashes = (fileName: string) => fileName.split(sep).join('/')

/** Turns a file name or document URI into an absolute file name with forward slashes, as TypeScript 7.1 reports it. */
export const toFileName = (file: DocumentIdentifier, currentDirectory: string) => {
  const fileName = typeof file === 'string' ? file : documentURIToFileName(file.uri)
  // Names starting with `^/` are virtual, not disk paths, so they are left as they are.
  if (fileName.startsWith('^/')) return toForwardSlashes(fileName)
  return isAbsolute(fileName)
    ? toForwardSlashes(normalize(fileName))
    : toForwardSlashes(resolve(currentDirectory, fileName))
}
