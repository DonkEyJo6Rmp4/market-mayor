import { newDemo } from './demo.js';

export function openDemoStorage(indexedDB, namespace) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('market-mayor-pages-v1:' + namespace, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('demo');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// 在同一筆 IndexedDB 交易內讀取與寫入最新資料，避免兩個分頁同時更新時蓋掉彼此的訂單。
export function demoTransaction(db, now, update) {
  return new Promise((resolve, reject) => {
    let mode = 'readonly';
    if (update) mode = 'readwrite';
    const transaction = db.transaction('demo', mode);
    const store = transaction.objectStore('demo');
    const request = store.get('current');
    let result;
    let failure;
    transaction.onabort = () => reject(failure ?? transaction.error ?? Error('無法寫入此瀏覽器。'));
    transaction.oncomplete = () => resolve(result);
    request.onsuccess = () => {
      try {
        const state = request.result ?? newDemo(now);
        result = state;
        if (update) {
          result = update(state);
          store.put(state, 'current');
        }
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
  });
}
