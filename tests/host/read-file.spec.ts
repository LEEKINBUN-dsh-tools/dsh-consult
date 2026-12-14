import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileAccessError, readWorkspaceFile } from '../../src/host/read-file.ts'

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dsh-consult-read-'))
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'a.txt'), 'hello\n', 'utf8')
  writeFileSync(join(root, '.env'), 'SECRET=1\n', 'utf8')
  writeFileSync(join(root, 'src', '.env.local'), 'SECRET=1\n', 'utf8')
  mkdirSync(join(root, 'node_modules'), { recursive: true })
  writeFileSync(join(root, 'node_modules', 'x.js'), 'x\n', 'utf8')
  writeFileSync(join(root, 'bin.dat'), 'a\0b', 'utf8')
  writeFileSync(join(root, 'large.txt'), 'x'.repeat(200), 'utf8')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('readWorkspaceFile', () => {
  it('reads a normal UTF-8 file inside the root', () => {
    const result = readWorkspaceFile(root, 'src/a.txt', 1024)
    expect(result.path).toBe('src/a.txt')
    expect(result.text).toBe('hello\n')
    expect(result.bytes).toBe(6)
  })

  it('rejects traversal, secrets, binary, and oversize files', () => {
    expect(() => readWorkspaceFile(root, '../outside.txt', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, '.env', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, 'src/.env.local', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, 'node_modules/x.js', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, 'bin.dat', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, 'large.txt', 100)).toThrow(FileAccessError)
  })

  it('rejects UNC and ADS shaped paths', () => {
    expect(() => readWorkspaceFile(root, '\\\\server\\share\\x', 1024)).toThrow(FileAccessError)
    expect(() => readWorkspaceFile(root, 'src/a.txt:secret', 1024)).toThrow(FileAccessError)
  })
})