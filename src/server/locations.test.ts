import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./config", () => ({ parseServerConfig: () => ({}) }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("coordinate resolution", () => {
  it("prefers a place coordinate over a map viewport and rejects invalid coordinates", async () => {
    const { coordinatesFromInput } = await import("./locations");
    expect(
      coordinatesFromInput({
        kind: "google-url",
        url: "https://www.google.com/maps/place/Test/@40,10,18z/data=!3d50.08!4d14.43",
      }),
    ).toEqual({ latitude: 50.08, longitude: 14.43 });
    expect(() =>
      coordinatesFromInput({ kind: "name", query: "95,14" }),
    ).toThrow("range");
  });
  it("deduplicates and caches lookups while spacing different requests", async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-03T00:00:00Z"));
    const starts: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        starts.push(Date.now());
        return { ok: true, json: async () => [{ lat: "50.08", lon: "14.43" }] };
      }),
    );
    const { resolveCoordinates } = await import("./locations");
    const first = resolveCoordinates("Prague");
    expect(resolveCoordinates("prague")).toBe(first);
    const second = resolveCoordinates("Brno");
    await vi.runAllTimersAsync();
    await Promise.all([first, second]);
    await resolveCoordinates("Prague");
    expect(starts).toHaveLength(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(1_100);
  });
});
