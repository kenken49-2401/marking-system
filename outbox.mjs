// Only synthetic IDs, destination fingerprints and the requested edits enter this store.
// The existing device-token module alone controls credential persistence.
import { saveResult, baseVersion } from './study-atlas.mjs?v=english-q5-20261216';

const destination = 'kenken49-2401/study-atlas-data:main:study-data/study.json';
const dbName = 'marking-outbox-v1:' + location.pathname;

async function digest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    x => x.toString(16).padStart(2,'0')).join('');
}
const scope = token => digest([destination, token]);

function transaction(write, run) {
  return new Promise((resolve,reject) => {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('jobs', {keyPath:'id', autoIncrement:true});
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(Error('端末の保存先を開けません。'));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('jobs', write ? 'readwrite' : 'readonly', {durability:'strict'});
        const request = run(tx.objectStore('jobs'));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error || Error('保存が中断されました。'));
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

export const pending = () => transaction(false, s => s.getAll());

export async function enqueue(token, result, date, target) {
  if (!globalThis.indexedDB || !navigator.locks?.request || !globalThis.crypto?.subtle || !crypto.randomUUID) {
    throw Error('端末での保存と再送には対応ブラウザーが必要です。');
  }
  const owner = await scope(token);
  const before = await baseVersion(token, result);
  const job = {owner, result, date, target, before, destination};
  job.id = await transaction(true, s => s.add(job));
  return job;
}

export async function drain(token, submitted, onSaved) {
  const owner = await scope(token);
  if (!navigator.locks) throw Error('このブラウザーでは同期できません。対応ブラウザーで保存してください。');
  return navigator.locks.request(dbName, async () => {
    let last;
    const jobs = await pending();
    for (const job of jobs) {
      if (job.owner !== owner || job.destination !== destination) continue;
      if (submitted && job.id > submitted.id) break;
      const record = await saveResult(token, job.result, job.date, {
        target:job.target, applied:job.after,
        guard:async (before, after, exists) => {
          if (job.before ? job.before !== before : exists && job.id !== submitted?.id) {
            throw Error('得点の更新を検出しました。送信待ちの内容を確認してください。');
          }
          job.before = before;
          job.after = after;
          await transaction(true, s => s.put(job));
          return;
        }
      });
      const next = jobs.find(x=>x.id>job.id && x.owner===owner && x.destination===destination &&
        x.result.year===job.result.year && x.result.subject===job.result.subject);
      const chain = next && job.after && (next.before === null || next.before === job.before);
      if (chain) next.before = job.after;
      await transaction(true, s => {
        if (chain) s.put(next);
        return s.delete(job.id);
      });
      onSaved(job);
      last = record;
    }
    return last;
  });
}

export async function cancel(job) {
  return navigator.locks.request(dbName, async () => {
    await transaction(true, s => s.delete(job.id));
  });
}
