import { afterEach, describe, expect, it, vi } from "vitest";
import { createSnapshot, getSnapshot } from "./snapshots";
import type { SearchResponseData } from "../lib/contracts";
vi.mock("server-only", () => ({}));
const response: SearchResponseData = {
  query: "Prague",
  minPixels: 2_000_000,
  results: [],
  fetchedCount: 0,
  undatedCount: 0,
  belowThresholdCount: 0,
  missingDimensionsCount: 0,
  downloadRestrictedCount: 0,
  capped: false,
  provider: "commons",
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("local snapshots", () => {
  it("allows only the owning session and expires at thirty minutes", () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot("owner", response);
    expect(getSnapshot(snapshot.snapshotId, "other")).toBeNull();
    expect(getSnapshot("unknown", "owner")).toBeNull();
    expect(getSnapshot(snapshot.snapshotId, "owner")).toEqual(snapshot);
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(getSnapshot(snapshot.snapshotId, "owner")).toBeNull();
  });
  it("refuses process-memory storage in production", () => {
    const snapshot = createSnapshot("owner", response);
    vi.stubEnv("NODE_ENV", "production");
    expect(() => createSnapshot("owner", response)).toThrow(
      "Production snapshot storage",
    );
    expect(getSnapshot(snapshot.snapshotId, "owner")).toBeNull();
  });
});
