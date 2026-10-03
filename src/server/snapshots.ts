import "server-only";
import { randomUUID } from "node:crypto";
import type { SearchResponse, SearchResponseData } from "../lib/contracts";

const SNAPSHOT_TTL_MS = 30 * 60 * 1000;
const MAX_SNAPSHOTS = 500;

interface StoredSnapshot {
  sessionId: string;
  expiresAt: number;
  response: SearchResponse;
}

const globalStore = globalThis as typeof globalThis & {
  fieldnotesSnapshots?: Map<string, StoredSnapshot>;
};
const snapshots = (globalStore.fieldnotesSnapshots ??= new Map());

function pruneExpired(now: number): void {
  for (const [id, snapshot] of snapshots) {
    if (snapshot.expiresAt <= now) snapshots.delete(id);
  }
  while (snapshots.size >= MAX_SNAPSHOTS) {
    const oldestId = snapshots.keys().next().value;
    if (!oldestId) break;
    snapshots.delete(oldestId);
  }
}

export function createSnapshot(
  sessionId: string,
  response: SearchResponseData,
): SearchResponse {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Production snapshot storage is not configured. Use the local development server or configure a durable snapshot adapter.",
    );
  }

  const now = Date.now();
  pruneExpired(now);
  const snapshotId = randomUUID();
  const snapshotExpiresAt = new Date(now + SNAPSHOT_TTL_MS).toISOString();
  const result: SearchResponse = { ...response, snapshotId, snapshotExpiresAt };
  snapshots.set(snapshotId, {
    sessionId,
    expiresAt: now + SNAPSHOT_TTL_MS,
    response: result,
  });
  return result;
}

export function createSessionId(): string {
  return randomUUID();
}

export function getSnapshot(
  snapshotId: string,
  sessionId: string,
): SearchResponse | null {
  if (process.env.NODE_ENV === "production") return null;

  const snapshot = snapshots.get(snapshotId);
  if (!snapshot || snapshot.expiresAt <= Date.now()) {
    snapshots.delete(snapshotId);
    return null;
  }
  if (snapshot.sessionId !== sessionId) return null;
  return snapshot.response;
}
