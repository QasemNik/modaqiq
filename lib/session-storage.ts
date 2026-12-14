import { DocParagraph, EditorialEdit, SourceTableEntry } from './types';

const DB_NAME = 'modaqiq_workspace_v1';
const DB_VERSION = 2;
const STORE_NAME = 'sessions';
const DOCUMENTS_STORE = 'documents';
const BUFFERS_STORE = 'document_buffers';
const ACTIVE_SESSION_KEY = 'active_session';
const ACTIVE_BUFFER_KEY = 'active_buffer';
const MAX_HISTORY_DOCUMENTS = 8;

export interface SavedWorkspaceSession {
  id?: string;
  fileName: string;
  isSample: boolean;
  originalBuffer: ArrayBuffer;
  paragraphs: DocParagraph[];
  wordCount: number;
  footnoteCount: number;
  estimatedPages: number;
  edits: EditorialEdit[];
  sourcesTable: SourceTableEntry[];
  savedAt: number;
}

export interface WorkspaceDocumentSummary {
  id: string;
  fileName: string;
  isSample: boolean;
  paragraphCount: number;
  wordCount: number;
  estimatedPages: number;
  editsCount: number;
  acceptedCount: number;
  pendingCount: number;
  reviewPercent: number;
  savedAt: number;
}

interface StoredSessionMeta {
  id?: string;
  fileName: string;
  isSample: boolean;
  bufferSignature: string;
  paragraphs: DocParagraph[];
  wordCount: number;
  footnoteCount: number;
  estimatedPages: number;
  edits: EditorialEdit[];
  sourcesTable: SourceTableEntry[];
  savedAt: number;
}

interface StoredBufferEntry {
  signature: string;
  buffer: ArrayBuffer;
}

const savedBufferSignatures = new Set<string>();

export function computeWorkspaceDocId(fileName: string, buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const head = bytes.length > 0 ? bytes[0] : 0;
  const mid = bytes.length > 2 ? bytes[Math.floor(bytes.length / 2)] : 0;
  const tail = bytes.length > 1 ? bytes[bytes.length - 1] : 0;
  return `${fileName}:${buffer.byteLength}:${head}-${mid}-${tail}`;
}

export function computeReviewProgressPercent(edits: EditorialEdit[]): number {
  const actionable = edits.filter((e) => !e.isVerified);
  if (actionable.length === 0) return 0;
  let decided = 0;
  for (const e of actionable) {
    if (e.status === 'accepted' || e.status === 'rejected') decided++;
  }
  return Math.round((decided / actionable.length) * 100);
}

function toDocumentSummary(meta: StoredSessionMeta): WorkspaceDocumentSummary {
  const rawEdits = Array.isArray(meta.edits) ? meta.edits : [];
  const edits = rawEdits.filter((e) => !e.isVerified);
  let acceptedCount = 0;
  let pendingCount = 0;
  for (const e of edits) {
    if (e.status === 'accepted') acceptedCount++;
    else if (e.status === 'pending') pendingCount++;
  }
  return {
    id: meta.id || meta.bufferSignature,
    fileName: meta.fileName,
    isSample: Boolean(meta.isSample),
    paragraphCount: Array.isArray(meta.paragraphs) ? meta.paragraphs.length : 0,
    wordCount: meta.wordCount ?? 0,
    estimatedPages: meta.estimatedPages ?? 1,
    editsCount: edits.length,
    acceptedCount,
    pendingCount,
    reviewPercent: computeReviewProgressPercent(edits),
    savedAt: meta.savedAt ?? Date.now(),
  };
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(DOCUMENTS_STORE)) {
          db.createObjectStore(DOCUMENTS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(BUFFERS_STORE)) {
          db.createObjectStore(BUFFERS_STORE);
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function saveWorkspaceSession(
  session: SavedWorkspaceSession
): Promise<string | null> {
  const db = await openWorkspaceDb();
  if (!db) return null;

  const signature = computeWorkspaceDocId(session.fileName, session.originalBuffer);
  const docId = session.id || signature;
  const shouldWriteBuffer = !savedBufferSignatures.has(docId);

  const meta: StoredSessionMeta & { id: string } = {
    id: docId,
    fileName: session.fileName,
    isSample: session.isSample,
    bufferSignature: signature,
    paragraphs: session.paragraphs,
    wordCount: session.wordCount,
    footnoteCount: session.footnoteCount,
    estimatedPages: session.estimatedPages,
    edits: session.edits,
    sourcesTable: session.sourcesTable,
    savedAt: session.savedAt,
  };

  return new Promise((resolve) => {
    let settled = false;
    const finish = (id: string | null) => {
      if (settled) return;
      settled = true;
      db.close();
      resolve(id);
    };
    try {
      const tx = db.transaction(
        [STORE_NAME, DOCUMENTS_STORE, BUFFERS_STORE],
        'readwrite'
      );
      const legacyStore = tx.objectStore(STORE_NAME);
      const docsStore = tx.objectStore(DOCUMENTS_STORE);
      const bufStore = tx.objectStore(BUFFERS_STORE);

      legacyStore.put(meta, ACTIVE_SESSION_KEY);
      docsStore.put(meta);

      if (shouldWriteBuffer) {
        const bufEntry: StoredBufferEntry = {
          signature,
          buffer: session.originalBuffer,
        };
        legacyStore.put(bufEntry, ACTIVE_BUFFER_KEY);
        bufStore.put(bufEntry, docId);
      }

      // Prune oldest documents beyond MAX_HISTORY_DOCUMENTS
      const getAllReq = docsStore.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as Array<StoredSessionMeta & { id: string }>) ?? [];
        if (all.length > MAX_HISTORY_DOCUMENTS) {
          all.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
          for (const stale of all.slice(MAX_HISTORY_DOCUMENTS)) {
            docsStore.delete(stale.id);
            bufStore.delete(stale.id);
            savedBufferSignatures.delete(stale.id);
          }
        }
      };

      tx.oncomplete = () => {
        savedBufferSignatures.add(docId);
        finish(docId);
      };
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function listWorkspaceDocuments(): Promise<WorkspaceDocumentSummary[]> {
  const db = await openWorkspaceDb();
  if (!db) return [];

  return new Promise((resolve) => {
    let settled = false;
    const finish = (list: WorkspaceDocumentSummary[]) => {
      if (settled) return;
      settled = true;
      db.close();
      resolve(list);
    };
    try {
      const tx = db.transaction([DOCUMENTS_STORE, STORE_NAME], 'readonly');
      const docsStore = tx.objectStore(DOCUMENTS_STORE);
      const legacyStore = tx.objectStore(STORE_NAME);

      const allReq = docsStore.getAll();
      const legacyReq = legacyStore.get(ACTIVE_SESSION_KEY);

      tx.oncomplete = () => {
        const entries = (allReq.result as StoredSessionMeta[]) ?? [];
        const byId = new Map<string, WorkspaceDocumentSummary>();
        for (const item of entries) {
          if (item && typeof item.fileName === 'string' && Array.isArray(item.paragraphs) && item.paragraphs.length > 0) {
            const summary = toDocumentSummary(item);
            byId.set(summary.id, summary);
          }
        }
        // Include legacy active session if not yet migrated into documents store
        const legacy = legacyReq.result as StoredSessionMeta | undefined;
        if (
          legacy &&
          typeof legacy.fileName === 'string' &&
          Array.isArray(legacy.paragraphs) &&
          legacy.paragraphs.length > 0
        ) {
          const summary = toDocumentSummary(legacy);
          if (!byId.has(summary.id)) {
            byId.set(summary.id, summary);
          }
        }
        const sorted = Array.from(byId.values()).sort((a, b) => b.savedAt - a.savedAt);
        finish(sorted);
      };
      tx.onerror = () => finish([]);
      tx.onabort = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

export async function loadWorkspaceDocumentById(
  docId: string
): Promise<SavedWorkspaceSession | null> {
  const db = await openWorkspaceDb();
  if (!db) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: SavedWorkspaceSession | null) => {
      if (settled) return;
      settled = true;
      db.close();
      resolve(result);
    };
    try {
      const tx = db.transaction(
        [DOCUMENTS_STORE, BUFFERS_STORE, STORE_NAME],
        'readonly'
      );
      const docsStore = tx.objectStore(DOCUMENTS_STORE);
      const bufStore = tx.objectStore(BUFFERS_STORE);
      const legacyStore = tx.objectStore(STORE_NAME);

      const metaReq = docsStore.get(docId);
      const bufReq = bufStore.get(docId);
      const legacyMetaReq = legacyStore.get(ACTIVE_SESSION_KEY);
      const legacyBufReq = legacyStore.get(ACTIVE_BUFFER_KEY);

      tx.oncomplete = () => {
        const rawMeta =
          (metaReq.result as (StoredSessionMeta & { originalBuffer?: ArrayBuffer }) | undefined) ??
          (legacyMetaReq.result as (StoredSessionMeta & { originalBuffer?: ArrayBuffer }) | undefined);
        const bufEntry =
          (bufReq.result as StoredBufferEntry | undefined) ??
          (legacyBufReq.result as StoredBufferEntry | undefined);

        if (
          !rawMeta ||
          typeof rawMeta.fileName !== 'string' ||
          !Array.isArray(rawMeta.paragraphs) ||
          rawMeta.paragraphs.length === 0
        ) {
          finish(null);
          return;
        }

        const resolvedBuffer =
          bufEntry && bufEntry.buffer instanceof ArrayBuffer
            ? bufEntry.buffer
            : rawMeta.originalBuffer instanceof ArrayBuffer
              ? rawMeta.originalBuffer
              : null;

        if (!resolvedBuffer) {
          finish(null);
          return;
        }

        const resolvedId =
          rawMeta.id ||
          rawMeta.bufferSignature ||
          computeWorkspaceDocId(rawMeta.fileName, resolvedBuffer);
        savedBufferSignatures.add(resolvedId);

        finish({
          id: resolvedId,
          fileName: rawMeta.fileName,
          isSample: Boolean(rawMeta.isSample),
          originalBuffer: resolvedBuffer,
          paragraphs: rawMeta.paragraphs,
          wordCount: rawMeta.wordCount,
          footnoteCount: rawMeta.footnoteCount,
          estimatedPages: rawMeta.estimatedPages,
          edits: Array.isArray(rawMeta.edits) ? rawMeta.edits : [],
          sourcesTable: Array.isArray(rawMeta.sourcesTable)
            ? rawMeta.sourcesTable
            : [],
          savedAt: rawMeta.savedAt,
        });
      };
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function deleteWorkspaceDocumentById(docId: string): Promise<void> {
  savedBufferSignatures.delete(docId);
  const db = await openWorkspaceDb();
  if (!db) return;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      db.close();
      resolve();
    };
    try {
      const tx = db.transaction(
        [DOCUMENTS_STORE, BUFFERS_STORE, STORE_NAME],
        'readwrite'
      );
      tx.objectStore(DOCUMENTS_STORE).delete(docId);
      tx.objectStore(BUFFERS_STORE).delete(docId);

      // Also clear legacy pointer if it referenced the deleted document
      const legacyStore = tx.objectStore(STORE_NAME);
      const activeReq = legacyStore.get(ACTIVE_SESSION_KEY);
      activeReq.onsuccess = () => {
        const active = activeReq.result as StoredSessionMeta | undefined;
        if (active && (active.id === docId || active.bufferSignature === docId)) {
          legacyStore.delete(ACTIVE_SESSION_KEY);
          legacyStore.delete(ACTIVE_BUFFER_KEY);
        }
      };

      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

export async function loadWorkspaceSession(): Promise<SavedWorkspaceSession | null> {
  const db = await openWorkspaceDb();
  if (!db) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: SavedWorkspaceSession | null) => {
      if (settled) return;
      settled = true;
      db.close();
      resolve(result);
    };
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const metaReq = store.get(ACTIVE_SESSION_KEY);
      const bufReq = store.get(ACTIVE_BUFFER_KEY);

      tx.oncomplete = () => {
        const rawMeta = metaReq.result as
          | (StoredSessionMeta & { originalBuffer?: ArrayBuffer })
          | undefined;
        const bufEntry = bufReq.result as StoredBufferEntry | undefined;

        if (
          !rawMeta ||
          typeof rawMeta.fileName !== 'string' ||
          !Array.isArray(rawMeta.paragraphs) ||
          rawMeta.paragraphs.length === 0
        ) {
          finish(null);
          return;
        }

        const resolvedBuffer =
          bufEntry &&
          bufEntry.buffer instanceof ArrayBuffer &&
          (!rawMeta.bufferSignature || bufEntry.signature === rawMeta.bufferSignature)
            ? bufEntry.buffer
            : rawMeta.originalBuffer instanceof ArrayBuffer
              ? rawMeta.originalBuffer
              : null;

        if (!resolvedBuffer) {
          finish(null);
          return;
        }

        const resolvedId =
          rawMeta.id ||
          rawMeta.bufferSignature ||
          computeWorkspaceDocId(rawMeta.fileName, resolvedBuffer);
        savedBufferSignatures.add(resolvedId);

        finish({
          id: resolvedId,
          fileName: rawMeta.fileName,
          isSample: Boolean(rawMeta.isSample),
          originalBuffer: resolvedBuffer,
          paragraphs: rawMeta.paragraphs,
          wordCount: rawMeta.wordCount,
          footnoteCount: rawMeta.footnoteCount,
          estimatedPages: rawMeta.estimatedPages,
          edits: Array.isArray(rawMeta.edits) ? rawMeta.edits : [],
          sourcesTable: Array.isArray(rawMeta.sourcesTable)
            ? rawMeta.sourcesTable
            : [],
          savedAt: rawMeta.savedAt,
        });
      };
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function clearWorkspaceSession(): Promise<void> {
  savedBufferSignatures.clear();
  const db = await openWorkspaceDb();
  if (!db) return;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      db.close();
      resolve();
    };
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(ACTIVE_SESSION_KEY);
      store.delete(ACTIVE_BUFFER_KEY);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}
