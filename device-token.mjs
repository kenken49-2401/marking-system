function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('marking-system-device-token', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('credentials');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('トークンの保存先を開けません。'));
  });
}

async function withStore(mode, action) {
  const database = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('credentials', mode);
      const request = action(transaction.objectStore('credentials'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? Error('トークンへの操作が中断されました。'));
    });
  } finally {
    database.close();
  }
}

export async function loadToken() {
  const entry = await withStore('readonly', store => store.get('atlas'));
  if (!entry) return '';
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: entry.iv }, entry.key, entry.payload);
  return new TextDecoder().decode(bytes);
}

export async function storeToken(token) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  await withStore('readwrite', store => store.put({ key, iv, payload }, 'atlas'));
}

export async function forgetToken() {
  await withStore('readwrite', store => store.delete('atlas'));
}
