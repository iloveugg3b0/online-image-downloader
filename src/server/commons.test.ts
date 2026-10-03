import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeLocationInput, searchCommons } from "./commons";

function commonsPage(
  pageid: number,
  title: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    pageid,
    title,
    imageinfo: [
      {
        width: 2001,
        height: 1000,
        timestamp: "2026-01-02T03:04:05Z",
        url: `https://upload.wikimedia.org/${pageid}.jpg`,
        thumburl: `https://upload.wikimedia.org/thumb-${pageid}.jpg`,
        descriptionurl: `https://commons.wikimedia.org/wiki/${title}`,
        extmetadata: {
          LicenseShortName: { value: "CC BY-SA 4.0" },
          LicenseUrl: {
            value: "https://creativecommons.org/licenses/by-sa/4.0/",
          },
          Artist: { value: "Test artist" },
        },
        ...overrides,
      },
    ],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizeLocationInput", () => {
  it("returns a trimmed location name", () => {
    expect(normalizeLocationInput({ kind: "name", query: "  Kyoto  " })).toBe(
      "Kyoto",
    );
  });

  it("extracts a query from a Google Maps URL", () => {
    expect(
      normalizeLocationInput({
        kind: "google-url",
        url: "https://www.google.com/maps/search/?api=1&query=Kyoto%2C%20Japan",
      }),
    ).toBe("Kyoto, Japan");
  });

  it("extracts coordinates from a Maps URL", () => {
    expect(
      normalizeLocationInput({
        kind: "google-url",
        url: "https://www.google.com/maps/@35.0116,135.7681,12z",
      }),
    ).toBe("35.0116, 135.7681");
  });

  it("rejects unrelated hosts and short links", () => {
    expect(() =>
      normalizeLocationInput({
        kind: "google-url",
        url: "https://maps.app.goo.gl/example",
      }),
    ).toThrow(/google\.com\/maps/);
  });

  it("filters, deduplicates, and sorts a complete bounded provider result", async () => {
    const firstPage = commonsPage(4, "File:Older.jpg", {
      timestamp: "2025-01-01T00:00:00-05:00",
    });
    const secondPage = commonsPage(2, "File:Newest.jpg", {
      timestamp: "2026-01-03T00:00:00Z",
    });
    const exactThreshold = commonsPage(3, "File:Exactly-2MP.jpg", {
      width: 2000,
      height: 1000,
    });
    const missingDimensions = commonsPage(5, "File:Missing-dimensions.jpg", {
      width: undefined,
    });
    const undated = commonsPage(6, "File:Undated.jpg", {
      timestamp: undefined,
    });
    const tieFirst = commonsPage(8, "File:Tie-first.jpg");
    const tieSecond = commonsPage(7, "File:Tie-second.jpg");

    let requestCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        requestCount += 1;
        return {
          ok: true,
          json: async () =>
            requestCount === 1
              ? {
                  query: {
                    pages: {
                      "4": firstPage,
                      "3": exactThreshold,
                      "5": missingDimensions,
                      "6": undated,
                    },
                  },
                  continue: { gsrcontinue: "next" },
                }
              : {
                  query: {
                    pages: {
                      "2": secondPage,
                      "8": tieFirst,
                      "7": tieSecond,
                      "4-duplicate": firstPage,
                    },
                  },
                },
        };
      }),
    );

    const response = await searchCommons(
      { kind: "name", query: "Kyoto" },
      2_000_000,
    );

    expect(requestCount).toBe(2);
    expect(response.results.map((image) => image.id)).toEqual([
      "2",
      "7",
      "8",
      "4",
    ]);
    expect(response.results[3]?.uploadedAt).toBe("2025-01-01T05:00:00.000Z");
    expect(response.belowThresholdCount).toBe(1);
    expect(response.missingDimensionsCount).toBe(1);
    expect(response.undatedCount).toBe(1);
    expect(response.fetchedCount).toBe(8);
  });
});
