// One origin-local record, chosen by the embedding page. The comparison and
// write run in the same exclusive transaction, including across browser tabs.
function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dx-gui', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('documents')
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      request.onsuccess = () => request.result.close()
      reject(new Error('Database upgrade blocked'))
    }
    request.onsuccess = () => resolve(request.result)
  })
}

function transact(db, key, job) {
  return new Promise((resolve, reject) => {
    const writing = job.type === 'write'
    const tx = db.transaction('documents', writing ? 'readwrite' : 'readonly')
    const records = tx.objectStore('documents')
    let reply
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve(reply)
    const request = records.openCursor(key)
    request.onsuccess = () => {
      const cursor = request.result
      const value = cursor ? cursor.value : null
      if (cursor && (typeof value !== 'string' || value.length > 262144)) {
        reply = {type: 'failed'}
      } else if (!writing) {
        reply = cursor ? {type: 'found', value} : {type: 'missing'}
      } else if (job.expected !== value) {
        reply = {type: 'conflict'}
      } else {
        records.put(job.value, key)
        reply = {type: 'stored'}
      }
    }
  })
}

export function localDocument(key) {
  return async job => {
    let db
    try {
      if (!globalThis.indexedDB) return {type: 'denied'}
      db = await open()
      return await transact(db, key, job)
    } catch (error) {
      return {type: ['SecurityError', 'NotAllowedError'].includes(error?.name) ? 'denied' : 'failed'}
    } finally { db?.close() }
  }
}
