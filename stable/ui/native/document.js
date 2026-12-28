import Gio from 'gi://Gio'
import GLib from 'gi://GLib'

for (const [begin, end] of [
  ['query_info_async', 'query_info_finish'],
  ['load_contents_async', 'load_contents_finish'],
  ['create_async', 'create_finish'],
  ['replace_async', 'replace_finish'],
  ['replace_contents_bytes_async', 'replace_contents_finish'],
  ['delete_async', 'delete_finish'],
  ['move_async', 'move_finish'],
]) Gio._promisify(Gio.File.prototype, begin, end)

const priority = GLib.PRIORITY_DEFAULT
const flags = Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION
const matches = (error, code) => error.matches?.(Gio.IOErrorEnum, code)
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

async function read(file) {
  try {
    const info = await file.query_info_async('standard::type,standard::size',
      Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, priority, null)
    if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > 1048576)
      throw new Error('Unsupported document')
    const [bytes, tag] = await file.load_contents_async(null)
    const value = decoder.decode(bytes)
    if (value.length > 262144) throw new Error('Document too large')
    return {value, tag}
  } catch (e) {
    if (matches(e, Gio.IOErrorEnum.NOT_FOUND)) return {value: null}
    throw e
  }
}

// Serialize cooperating windows with an exclusive, private sibling. Never
// break a lock automatically. Existing contents also need a matching file tag.
async function write(file, lock, job) {
  if (GLib.mkdir_with_parents(file.get_parent().get_path(), 0o700) !== 0) return {type: 'denied'}
  let stream
  try {
    stream = await lock.create_async(Gio.FileCreateFlags.PRIVATE, priority, null)
  } catch (e) {
    if (matches(e, Gio.IOErrorEnum.EXISTS)) return {type: 'failed'}
    throw e
  }
  let moved = false
  try {
    stream.close(null)
    const {value, tag} = await read(file)
    if (job.expected !== value) return {type: 'conflict'}
    const bytes = new GLib.Bytes(new TextEncoder().encode(job.value))
    if (value === null) {
      if (bytes.get_size()) await lock.replace_contents_bytes_async(bytes, null, false, flags, null)
      await lock.move_async(file, Gio.FileCopyFlags.NONE, priority, null, null)
      moved = true
    } else {
      if (!tag) return {type: 'failed'}
      if (bytes.get_size()) await file.replace_contents_bytes_async(bytes, tag, false, flags, null)
      else (await file.replace_async(tag, false, flags, priority, null)).close(null)
    }
    return {type: 'stored'}
  } finally {
    if (!moved) await lock.delete_async(priority, null)
  }
}

// The embedding host chooses a single name. No part of the path comes from dX.
export function localDocument(key, base = GLib.get_user_data_dir()) {
  if (!/^[a-z][a-z0-9-]*$/.test(key)) throw new Error('Invalid document name')
  const dir = Gio.File.new_for_path(base).get_child('dx-gui')
  const file = dir.get_child(key + '.json')
  const lock = dir.get_child(key + '.lock')
  return async job => {
    try {
      if (job.type === 'write') return await write(file, lock, job)
      const {value} = await read(file)
      return value === null ? {type: 'missing'} : {type: 'found', value}
    } catch (e) {
      if (matches(e, Gio.IOErrorEnum.PERMISSION_DENIED) || matches(e, Gio.IOErrorEnum.READ_ONLY))
        return {type: 'denied'}
      if (matches(e, Gio.IOErrorEnum.WRONG_ETAG) || matches(e, Gio.IOErrorEnum.EXISTS))
        return {type: 'conflict'}
      return {type: 'failed'}
    }
  }
}

// The file handle comes from the user's save dialog. The program supplies
// contents only and never receives a path or a reusable grant.
export async function saveSnapshot(file, text) {
  const bytes = new GLib.Bytes(new TextEncoder().encode(text))
  await file.replace_contents_bytes_async(bytes, null, false,
    Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null)
}

// Only the chosen text crosses into the program. Keep the handle in GTK.
export async function openSnapshot(file) {
  const {value} = await read(file)
  if (value === null) throw new Error('Missing snapshot')
  return value.replace(/^\uFEFF/, '')
}
