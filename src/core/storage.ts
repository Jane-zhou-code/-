import type {
  BacktestBackup,
  BacktestBundle,
  LocalNote,
  StoredDatasetRecord,
} from '../types/protocol';

const DB_NAME = 'guchi_huikan_local_v1';
const DB_VERSION = 1;
const STORE_DATASETS = 'datasets';
const STORE_NOTES = 'notes';
const STORE_META = 'meta';

export interface StorageSnapshot {
  datasets: StoredDatasetRecord[];
  notes: LocalNote[];
  activeDatasetId: string | null;
}

export interface LocalStore {
  loadAll(): Promise<StorageSnapshot>;
  saveBundleUpdate(bundle: BacktestBundle, contentHash: string): Promise<StoredDatasetRecord>;
  restoreBackup(backup: BacktestBackup, contentHash: string): Promise<StoredDatasetRecord>;
  upsertNote(note: LocalNote): Promise<void>;
  deleteNote(noteId: string): Promise<void>;
  setActiveDatasetId(datasetId: string | null): Promise<void>;
  deleteDataset(datasetId: string): Promise<void>;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DATASETS)) {
        db.createObjectStore(STORE_DATASETS, { keyPath: 'dataset_id' });
      }
      if (!db.objectStoreNames.contains(STORE_NOTES)) {
        const notesStore = db.createObjectStore(STORE_NOTES, { keyPath: 'id' });
        notesStore.createIndex('by_dataset', 'dataset_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地存储'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('本地存储读写失败'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('本地存储事务已中止'));
    tx.onerror = () => reject(tx.error ?? new Error('本地存储事务出错'));
  });
}

export function requestPersistentStorage(): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist();
    }
  } catch {
    // Ignore on unsupported browsers
  }
}

export function createIndexedDbStore(): LocalStore {
  return {
    async loadAll(): Promise<StorageSnapshot> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_DATASETS, STORE_NOTES, STORE_META], 'readonly');
        const datasets = (await reqPromise(tx.objectStore(STORE_DATASETS).getAll())) as StoredDatasetRecord[];
        const notes = (await reqPromise(tx.objectStore(STORE_NOTES).getAll())) as LocalNote[];
        const metaRow = (await reqPromise(tx.objectStore(STORE_META).get('active_dataset_id'))) as
          | { key: string; value: string | null }
          | undefined;
        await txDone(tx);
        return {
          datasets,
          notes,
          activeDatasetId: metaRow?.value ?? datasets[0]?.dataset_id ?? null,
        };
      } finally {
        db.close();
      }
    },

    async saveBundleUpdate(bundle: BacktestBundle, contentHash: string): Promise<StoredDatasetRecord> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_DATASETS, STORE_META], 'readwrite');
        const dsStore = tx.objectStore(STORE_DATASETS);
        const existing = (await reqPromise(dsStore.get(bundle.dataset_id))) as StoredDatasetRecord | undefined;

        const seenHashes: Record<string, string> = {
          ...(existing?.seen_bundle_hashes ?? {}),
          [bundle.bundle_id]: contentHash,
        };

        const record: StoredDatasetRecord = {
          dataset_id: bundle.dataset_id,
          data_kind: bundle.data_kind,
          current_revision: bundle.revision,
          current_bundle_id: bundle.bundle_id,
          content_hash: contentHash,
          bundle,
          previous_bundle: existing ? existing.bundle : null,
          seen_bundle_hashes: seenHashes,
          updated_at: new Date().toISOString(),
        };

        dsStore.put(record);
        tx.objectStore(STORE_META).put({ key: 'active_dataset_id', value: bundle.dataset_id });
        await txDone(tx);
        requestPersistentStorage();
        return record;
      } finally {
        db.close();
      }
    },

    async restoreBackup(backup: BacktestBackup, contentHash: string): Promise<StoredDatasetRecord> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_DATASETS, STORE_NOTES, STORE_META], 'readwrite');
        const dsStore = tx.objectStore(STORE_DATASETS);
        const notesStore = tx.objectStore(STORE_NOTES);
        const existing = (await reqPromise(dsStore.get(backup.bundle.dataset_id))) as StoredDatasetRecord | undefined;

        const record: StoredDatasetRecord = {
          dataset_id: backup.bundle.dataset_id,
          data_kind: backup.bundle.data_kind,
          current_revision: backup.bundle.revision,
          current_bundle_id: backup.bundle.bundle_id,
          content_hash: contentHash,
          bundle: backup.bundle,
          previous_bundle: existing ? existing.bundle : null,
          seen_bundle_hashes: {
            [backup.bundle.bundle_id]: contentHash,
          },
          updated_at: new Date().toISOString(),
        };

        // Atomically replace notes belonging ONLY to this dataset_id
        const existingNotes = (await reqPromise(
          notesStore.index('by_dataset').getAll(backup.bundle.dataset_id)
        )) as LocalNote[];
        for (const n of existingNotes) {
          notesStore.delete(n.id);
        }
        for (const n of backup.local_notes) {
          notesStore.put(n);
        }

        dsStore.put(record);
        tx.objectStore(STORE_META).put({ key: 'active_dataset_id', value: backup.bundle.dataset_id });
        await txDone(tx);
        requestPersistentStorage();
        return record;
      } finally {
        db.close();
      }
    },

    async upsertNote(note: LocalNote): Promise<void> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_NOTES], 'readwrite');
        tx.objectStore(STORE_NOTES).put(note);
        await txDone(tx);
      } finally {
        db.close();
      }
    },

    async deleteNote(noteId: string): Promise<void> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_NOTES], 'readwrite');
        tx.objectStore(STORE_NOTES).delete(noteId);
        await txDone(tx);
      } finally {
        db.close();
      }
    },

    async setActiveDatasetId(datasetId: string | null): Promise<void> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_META], 'readwrite');
        tx.objectStore(STORE_META).put({ key: 'active_dataset_id', value: datasetId });
        await txDone(tx);
      } finally {
        db.close();
      }
    },

    async deleteDataset(datasetId: string): Promise<void> {
      const db = await openDb();
      try {
        const tx = db.transaction([STORE_DATASETS, STORE_NOTES, STORE_META], 'readwrite');
        tx.objectStore(STORE_DATASETS).delete(datasetId);
        const notesStore = tx.objectStore(STORE_NOTES);
        const notes = (await reqPromise(notesStore.index('by_dataset').getAll(datasetId))) as LocalNote[];
        for (const n of notes) notesStore.delete(n.id);

        const remaining = (await reqPromise(tx.objectStore(STORE_DATASETS).getAll())) as StoredDatasetRecord[];
        const nextId = remaining.find((d) => d.dataset_id !== datasetId)?.dataset_id ?? null;
        tx.objectStore(STORE_META).put({ key: 'active_dataset_id', value: nextId });
        await txDone(tx);
      } finally {
        db.close();
      }
    },
  };
}

/**
 * Pure in-memory store for deterministic unit tests (supports optional simulated failure).
 */
export function createMemoryStore(options?: { failNextWrite?: boolean }): LocalStore & {
  setFailNextWrite(v: boolean): void;
} {
  const datasets = new Map<string, StoredDatasetRecord>();
  const notes = new Map<string, LocalNote>();
  let activeDatasetId: string | null = null;
  let failNext = options?.failNextWrite ?? false;

  const checkFail = () => {
    if (failNext) {
      failNext = false;
      throw new Error('模拟存储写入失败');
    }
  };

  return {
    setFailNextWrite(v: boolean) {
      failNext = v;
    },
    async loadAll(): Promise<StorageSnapshot> {
      return {
        datasets: Array.from(datasets.values()),
        notes: Array.from(notes.values()),
        activeDatasetId,
      };
    },
    async saveBundleUpdate(bundle: BacktestBundle, contentHash: string): Promise<StoredDatasetRecord> {
      checkFail();
      const existing = datasets.get(bundle.dataset_id);
      const record: StoredDatasetRecord = {
        dataset_id: bundle.dataset_id,
        data_kind: bundle.data_kind,
        current_revision: bundle.revision,
        current_bundle_id: bundle.bundle_id,
        content_hash: contentHash,
        bundle,
        previous_bundle: existing?.bundle ?? null,
        seen_bundle_hashes: {
          ...(existing?.seen_bundle_hashes ?? {}),
          [bundle.bundle_id]: contentHash,
        },
        updated_at: new Date().toISOString(),
      };
      datasets.set(bundle.dataset_id, record);
      activeDatasetId = bundle.dataset_id;
      return record;
    },
    async restoreBackup(backup: BacktestBackup, contentHash: string): Promise<StoredDatasetRecord> {
      checkFail();
      const existing = datasets.get(backup.bundle.dataset_id);
      const record: StoredDatasetRecord = {
        dataset_id: backup.bundle.dataset_id,
        data_kind: backup.bundle.data_kind,
        current_revision: backup.bundle.revision,
        current_bundle_id: backup.bundle.bundle_id,
        content_hash: contentHash,
        bundle: backup.bundle,
        previous_bundle: existing?.bundle ?? null,
        seen_bundle_hashes: { [backup.bundle.bundle_id]: contentHash },
        updated_at: new Date().toISOString(),
      };
      for (const [id, n] of Array.from(notes.entries())) {
        if (n.dataset_id === backup.bundle.dataset_id) notes.delete(id);
      }
      for (const n of backup.local_notes) notes.set(n.id, n);
      datasets.set(backup.bundle.dataset_id, record);
      activeDatasetId = backup.bundle.dataset_id;
      return record;
    },
    async upsertNote(note: LocalNote): Promise<void> {
      checkFail();
      notes.set(note.id, note);
    },
    async deleteNote(noteId: string): Promise<void> {
      checkFail();
      notes.delete(noteId);
    },
    async setActiveDatasetId(datasetId: string | null): Promise<void> {
      activeDatasetId = datasetId;
    },
    async deleteDataset(datasetId: string): Promise<void> {
      datasets.delete(datasetId);
      for (const [id, n] of Array.from(notes.entries())) {
        if (n.dataset_id === datasetId) notes.delete(id);
      }
      if (activeDatasetId === datasetId) {
        activeDatasetId = Array.from(datasets.keys())[0] ?? null;
      }
    },
  };
}

export function buildBackupJson(bundle: BacktestBundle, notes: LocalNote[]): BacktestBackup {
  return {
    format: 'jane_backtest_backup',
    schema_version: '1.0.0',
    exported_at: new Date().toISOString(),
    bundle,
    local_notes: notes.filter((n) => n.dataset_id === bundle.dataset_id),
  };
}
