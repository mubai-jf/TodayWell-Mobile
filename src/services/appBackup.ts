import { pad2 } from '../lib/date'

const BACKUP_DIR = 'todaywell-backups'

interface PlusIoLike {
  PRIVATE_DOC: number | string
  requestFileSystem: (
    type: number | string,
    success: (fs: PlusFs) => void,
    fail?: (e: unknown) => void,
  ) => void
  convertLocalFileSystemURL?: (url: string) => string
  FileReader?: new () => PlusFileReader
}

interface PlusFs {
  root: PlusDirectoryEntry
}

interface PlusDirectoryEntry {
  getDirectory: (
    name: string,
    options: { create?: boolean },
    success: (dir: PlusDirectoryEntry) => void,
    fail?: (e: unknown) => void,
  ) => void
  getFile: (
    name: string,
    options: { create?: boolean },
    success: (file: PlusFileEntry) => void,
    fail?: (e: unknown) => void,
  ) => void
  createReader: () => { readEntries: (success: (list: PlusFileEntry[]) => void, fail?: (e: unknown) => void) => void }
  isFile?: boolean
  isDirectory?: boolean
  name: string
  file: (success: (f: unknown) => void, fail?: (e: unknown) => void) => void
  toURL: () => string
}

interface PlusFileEntry {
  createWriter: (
    success: (writer: PlusFileWriter) => void,
    fail?: (e: unknown) => void,
  ) => void
  toURL: () => string
  file: (success: (f: unknown) => void, fail?: (e: unknown) => void) => void
  isFile?: boolean
  name: string
}

interface PlusFileWriter {
  onwriteend: (() => void) | null
  onerror: ((e: unknown) => void) | null
  write: (data: string) => void
}

interface PlusFileReader {
  onloadend: ((e: { target?: { result?: unknown }; result?: unknown }) => void) | null
  onerror: ((e: unknown) => void) | null
  readAsText: (file: unknown, encoding?: string) => void
  result?: unknown
}

function getIo(): PlusIoLike | null {
  return (globalThis as { plus?: { io?: PlusIoLike } }).plus?.io ?? null
}

function requestFs(): Promise<PlusFs> {
  const io = getIo()
  if (!io) return Promise.reject(new Error('NO_PLUS'))
  return new Promise((resolve, reject) => {
    io.requestFileSystem(io.PRIVATE_DOC, (fs) => resolve(fs), (e) => reject(e))
  })
}

function getDir(fs: PlusFs, name: string, create: boolean): Promise<PlusDirectoryEntry> {
  return new Promise((resolve, reject) => {
    fs.root.getDirectory(
      name,
      { create },
      (dir) => resolve(dir),
      (e) => reject(e),
    )
  })
}

function getFile(dir: PlusDirectoryEntry, name: string, create: boolean): Promise<PlusFileEntry> {
  return new Promise((resolve, reject) => {
    dir.getFile(
      name,
      { create },
      (file) => resolve(file),
      (e) => reject(e),
    )
  })
}

function listEntries(dir: PlusDirectoryEntry): Promise<PlusFileEntry[]> {
  return new Promise((resolve, reject) => {
    dir.createReader().readEntries(
      (list) => resolve(list as unknown as PlusFileEntry[]),
      (e) => reject(e),
    )
  })
}

function stamp(now: Date): string {
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
}

/** 把备份 JSON 写入应用文档目录，返回可读的本地路径 */
export async function saveAppBackup(jsonText: string, now: Date = new Date()): Promise<string> {
  const fs = await requestFs()
  const dir = await getDir(fs, BACKUP_DIR, true)
  const fileName = `todaywell-backup-${stamp(now)}.json`
  const fileEntry = await getFile(dir, fileName, true)
  await new Promise<void>((resolve, reject) => {
    fileEntry.createWriter(
      (writer) => {
        writer.onwriteend = () => resolve()
        writer.onerror = (e) => reject(e)
        writer.write(jsonText)
      },
      (e) => reject(e),
    )
  })
  const url = fileEntry.toURL()
  const io = getIo()
  try {
    return io?.convertLocalFileSystemURL ? io.convertLocalFileSystemURL(url) : url
  } catch {
    return url
  }
}

/** 列出应用内已导出的备份文件名（新→旧） */
export async function listAppBackupNames(): Promise<string[]> {
  const fs = await requestFs()
  let dir: PlusDirectoryEntry
  try {
    dir = await getDir(fs, BACKUP_DIR, false)
  } catch {
    return []
  }
  const entries = await listEntries(dir)
  return entries
    .filter((e) => e.name && /^todaywell-backup-.*\.json$/i.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse()
}

/** 按文件名读取应用内备份内容 */
export async function readAppBackupByName(name: string): Promise<string> {
  const fs = await requestFs()
  const dir = await getDir(fs, BACKUP_DIR, false)
  const entries = await listEntries(dir)
  const target = entries.find((e) => e.name === name)
  if (!target) throw new Error('BACKUP_NOT_FOUND')
  const file = await new Promise<unknown>((resolve, reject) => {
    target.file(
      (f: unknown) => resolve(f),
      (e: unknown) => reject(e),
    )
  })
  const io = getIo()
  if (!io?.FileReader) throw new Error('NO_FILE_READER')
  return new Promise((resolve, reject) => {
    const reader = new io.FileReader!()
    reader.onloadend = (e) => {
      resolve(String(e?.target?.result ?? reader.result ?? ''))
    }
    reader.onerror = (e) => reject(e)
    reader.readAsText(file, 'utf-8')
  })
}
