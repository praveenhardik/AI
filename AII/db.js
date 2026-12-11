/**
 * IndexedDB Persistence Layer for NexusAI
 * Stores conversations, messages, and unlimited binary/base64 attachments
 * without hitting localStorage's 5MB cap.
 */
(function (global) {
  const DB_NAME = 'NexusAI_DB';
  const DB_VERSION = 1;
  const STORE_CHATS = 'chats';

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_CHATS)) {
          const store = db.createObjectStore(STORE_CHATS, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function getAllChats() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CHATS, 'readonly');
      const store = tx.objectStore(STORE_CHATS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function saveChat(chat) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CHATS, 'readwrite');
      const store = tx.objectStore(STORE_CHATS);
      const req = store.put(chat);
      req.onsuccess = () => resolve(chat);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteChat(chatId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CHATS, 'readwrite');
      const store = tx.objectStore(STORE_CHATS);
      const req = store.delete(chatId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  global.NexusDB = {
    getAllChats,
    saveChat,
    deleteChat
  };
})(window);
