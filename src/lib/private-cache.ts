import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';

const slot = 'pennywise-private-v2';
const allowed = /^pennywise_(active_user|signed_out|ledger|ai_conversations|ai_active_conv)_v1($|_)/;
const values = new Map<string,string>();
let queue = Promise.resolve();
let ready: Promise<void> | undefined;
let db: IDBDatabase | undefined;
type Envelope = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };

// A non-exportable browser key protects the stored snapshot at rest.
// It cannot protect against scripts running in the same origin.
async function openWebCache() {
  db = await new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open(slot,1);
    request.onupgradeneeded = () => request.result.createObjectStore('cache');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  const envelope = await new Promise<Envelope | undefined>((resolve,reject) => {
    const request = db!.transaction('cache').objectStore('cache').get(slot);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!envelope) return null;
  const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv:envelope.iv},envelope.key,envelope.data);
  return new TextDecoder().decode(bytes);
}

async function save(snapshot: string | null) {
  if (Capacitor.isNativePlatform()) {
    if (snapshot) await SecureStorage.setItem(slot,snapshot);
    else await SecureStorage.removeItem(slot);
    return;
  }
  if (!db) return;
  let envelope: Envelope | undefined;
  if (snapshot) {
    const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(snapshot));
    envelope = {key,iv,data};
  }
  await new Promise<void>((resolve,reject) => {
    const tx = db!.transaction('cache','readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore('cache');
    if (envelope) store.put(envelope,slot);
    else store.delete(slot);
  });
}

function commit() {
  const snapshot = values.size ? JSON.stringify([...values]) : null;
  queue = queue.then(() => save(snapshot)).catch(() => {
    console.warn('Private cache unavailable. Offline changes may not persist.');
  });
}
export const privateCache: Storage = {
  get length(){return values.size;},
  key(i:number){return [...values.keys()][i] ?? null;},
  getItem(key:string){return values.get(key) ?? null;},
  setItem(key:string,value:string){
    if (!allowed.test(key) || values.get(key) === value) return;
    values.set(key,value);
    commit();
  },
  removeItem(key:string){if(values.delete(key)) commit();},
  clear(){values.clear();commit();},
};
export function flushPrivateCache(){return queue;}

async function restore() {
  const native = Capacitor.isNativePlatform();
  try {
    const raw = native ? await SecureStorage.getItem(slot) : await openWebCache();
    if (raw) {
      for (const [key,value] of JSON.parse(raw)) {
        if (allowed.test(key) && typeof value === 'string') values.set(key,value);
      }
    }
    // Move legacy records before removing their plaintext copies.
    const legacy = Object.keys(localStorage).filter(k => allowed.test(k));
    for (const key of legacy) {
      const value = localStorage.getItem(key);
      if (!raw && value !== null) values.set(key,value);
    }
    if (legacy.length) {
      await save(JSON.stringify([...values]));
      for (const key of legacy) localStorage.removeItem(key);
    }
  } catch { console.warn('Could not restore the private cache. Connect to sync.'); }
}
export function preparePrivateCache(){return ready ??= restore();}

// Supabase expects an asynchronous storage adapter on Android.
export const nativeSessionStorage = {
  async getItem(key:string) {
    const current = await SecureStorage.getItem(key);
    const legacy = localStorage.getItem(key);
    if (!current && legacy) await SecureStorage.setItem(key,legacy);
    localStorage.removeItem(key);
    return current ?? legacy;
  },
  async setItem(key:string,value:string) {
    await SecureStorage.setItem(key,value);
    localStorage.removeItem(key);
  },
  async removeItem(key:string) {
    localStorage.removeItem(key);
    await SecureStorage.removeItem(key);
  },
};
