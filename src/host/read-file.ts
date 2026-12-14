/** Scoped read-only file access for Sol. The final path is verified through
 * realpath and the opened handle; no directory enumeration, no UNC/device/ADS,
 * no secrets. */
import { closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { basename, relative, resolve, sep } from 'node:path'

export class FileAccessError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'FileAccessError'
  }
}

const DENY_SEGMENTS = new Set(['.git', 'node_modules', '.dsh', '.ssh', '.aws', '.gnupg'])
const DENY_NAMES = [
  /^\.env(\..*)?$/i,
  /\.(pem|key|pfx|p12|jks)$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)(\..*)?$/i,
  /^apikey(\..*)?$/i,
  /^secrets?(\..*)?$/i,
  /^credentials?(\..*)?$/i,
]

export interface ReadFileResult {
  path: string
  bytes: number
  text: string
}

export function readWorkspaceFile(root: string, requested: string, maxBytes: number): ReadFileResult {
  if (typeof requested !== 'string' || requested.trim() === '') throw new FileAccessError('EMPTY_PATH', '文件路径为空')
  if (requested.includes('\0')) throw new FileAccessError('INVALID_PATH', '路径包含 NUL')
  if (/^[\\/]{2}/.test(requested)) throw new FileAccessError('UNC_DENIED', '不允许 UNC 路径')
  if (/^[\\/]?\.[\\/]/.test(requested) && relative(root, resolve(root, requested)).startsWith('..')) {
    throw new FileAccessError('OUTSIDE_ROOT', '路径越出工作区')
  }
  const rootReal = realpathSync.native(resolve(root))
  const candidate = resolve(rootReal, requested)
  let real: string
  try {
    real = realpathSync.native(candidate)
  } catch {
    throw new FileAccessError('NOT_FOUND', '文件不存在')
  }
  const rel = relative(rootReal, real)
  if (rel === '' || rel.startsWith('..') || rel.includes(`..${sep}`)) {
    throw new FileAccessError('OUTSIDE_ROOT', '路径越出工作区')
  }
  if (rel.includes(':')) throw new FileAccessError('ADS_DENIED', '不允许备用数据流路径')
  const segments = rel.split(/[\\/]/)
  for (const segment of segments) {
    if (DENY_SEGMENTS.has(segment.toLowerCase())) throw new FileAccessError('DENIED_PATH', `路径含禁止目录：${segment}`)
  }
  const name = basename(real)
  for (const pattern of DENY_NAMES) {
    if (pattern.test(name)) throw new FileAccessError('DENIED_PATH', `不允许读取密钥/凭据类文件：${name}`)
  }
  const fd = openSync(real, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw new FileAccessError('NOT_FILE', '不是普通文件')
    if (stat.size > maxBytes) throw new FileAccessError('TOO_LARGE', `文件超过 ${maxBytes} 字节`)
    const buffer = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < buffer.length) {
      const read = readSync(fd, buffer, offset, buffer.length - offset, offset)
      if (read <= 0) break
      offset += read
    }
    const bytes = buffer.subarray(0, offset)
    if (bytes.includes(0)) throw new FileAccessError('BINARY', '二进制文件不读')
    const text = bytes.toString('utf8')
    return { path: rel.split(sep).join('/'), bytes: offset, text }
  } finally {
    closeSync(fd)
  }
}