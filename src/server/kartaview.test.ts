import { afterEach, describe, expect, it, vi } from "vitest";
import { searchKartaView } from "./kartaview";

vi.mock("./config", () => ({ parseServerConfig: () => ({}) }));
const location = {
  kind: "google-url" as const,
  url: "https://www.google.com/maps/@50.08,14.43,18z",
};
function photo(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    sequenceId: "123",
    sequenceIndex: id,
    width: "2001",
    height: "1000",
    shotDate: "2025-04-12 08:33:34.000",
    imageLthUrl: "https://cdn.kartaview.org/photo.jpg",
    ...extra,
  };
}
afterEach(() => vi.unstubAllGlobals());
describe("KartaView", () => {
  it("filters strict dimensions and dates, deduplicates, sorts days, and remains view-only", async () => {
    const fetchMock = vi.fn(async (_url: URL) => ({
      ok: true,
      json: async () => ({
        status: { apiCode: 600 },
        result: {
          data: [
            photo("2"),
            photo("1"),
            photo("1"),
            photo("3", { shotDate: "2025-05-01 10:00:00" }),
            photo("4", { width: "2000" }),
            photo("5", { height: null }),
            photo("6", { shotDate: null, dateAdded: "2025-01-01" }),
            photo("7", { shotDate: "2025-02-30" }),
            photo("8", { shotDate: "2999-01-01" }),
            photo("9", { imageLthUrl: "https://example.com/private.jpg" }),
          ],
          hasMoreData: true,
        },
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await searchKartaView(location, 2_000_000);
    expect(result.results.map((image) => image.id)).toEqual(["3", "1", "2"]);
    expect(result.belowThresholdCount).toBe(1);
    expect(result.missingDimensionsCount).toBe(2);
    expect(result.undatedCount).toBe(3);
    expect(result.capped).toBe(true);
    expect(result.results[0]).toMatchObject({
      uploadedAt: null,
      capturedDate: "2025-05-01",
      downloadable: false,
      pageUrl: "https://kartaview.org/details/123/3",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("radius=250");
  });
  it("returns an empty search for the provider's no-nearby-photos response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          status: {
            apiCode: 601,
            apiMessage: "The request has an empty response",
            httpCode: 200,
            httpMessage: "Success",
            result: null,
          },
        }),
      })),
    );
    const result = await searchKartaView(location, 2_000_000);
    expect(result).toMatchObject({
      provider: "kartaview",
      results: [],
      fetchedCount: 0,
      capped: false,
      undatedCount: 0,
      missingDimensionsCount: 0,
    });
  });
  it("rejects invalid provider envelopes and non-success HTTP responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ result: { data: [] } }),
      })),
    );
    await expect(searchKartaView(location, 2_000_000)).rejects.toThrow(
      "invalid response",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 429 })),
    );
    await expect(searchKartaView(location, 2_000_000)).rejects.toThrow("429");
  });
  it("rejects unsupported URLs and out-of-range coordinates without network calls", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      searchKartaView(
        { kind: "google-url", url: "https://example.com/maps/@50,14" },
        2_000_000,
      ),
    ).rejects.toThrow();
    await expect(
      searchKartaView({ kind: "name", query: "95, 14" }, 2_000_000),
    ).rejects.toThrow("range");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
