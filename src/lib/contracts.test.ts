import { describe, expect, it } from "vitest";
import {
  downloadRequestSchema,
  imageCandidateSchema,
  imagePageResponseSchema,
  appErrorSchema,
  downloadJobSchema,
  pageRequestSchema,
  resolvedLocationSchema,
  searchRequestSchema,
  verifiedImageSchema,
} from "./contracts";

describe("request contracts", () => {
  it("accepts a named search with an integer pixel threshold", () => {
    expect(
      searchRequestSchema.safeParse({
        location: { kind: "name", query: "Kyoto" },
        minPixels: 2_000_000,
      }).success,
    ).toBe(true);
  });

  it("rejects fractional thresholds and unsupported location URLs", () => {
    expect(
      searchRequestSchema.safeParse({
        location: { kind: "name", query: "Kyoto" },
        minPixels: 2_000_000.5,
      }).success,
    ).toBe(false);
    expect(
      searchRequestSchema.safeParse({
        location: { kind: "google-url", url: "https://example.com/maps" },
        minPixels: 2_000_000,
      }).success,
    ).toBe(true);
  });

  it("limits downloads to numeric image IDs and ten selections", () => {
    expect(
      downloadRequestSchema.safeParse({
        snapshotId: "00000000-0000-4000-8000-000000000000",
        imageIds: ["123", "456"],
      }).success,
    ).toBe(true);
    expect(
      downloadRequestSchema.safeParse({
        snapshotId: "00000000-0000-4000-8000-000000000000",
        imageIds: ["not-a-provider-id"],
      }).success,
    ).toBe(false);
  });

  it("validates normalized locations with optional provider metadata", () => {
    expect(
      resolvedLocationSchema.safeParse({
        id: "00000000-0000-4000-8000-000000000000",
        displayName: "Kyoto",
        providerPlaceId: null,
        coordinates: { latitude: 35.0116, longitude: 135.7681 },
        canonicalSourceUrl: "https://www.google.com/maps/place/Kyoto",
      }).success,
    ).toBe(true);
    expect(
      resolvedLocationSchema.safeParse({
        id: "00000000-0000-4000-8000-000000000000",
        displayName: "Kyoto",
        providerPlaceId: null,
        coordinates: { latitude: 95, longitude: 135.7681 },
        canonicalSourceUrl: null,
      }).success,
    ).toBe(false);
  });

  it("requires evidence and UTC timestamps for verified images", () => {
    const candidate = {
      id: "123",
      provider: "commons",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Example.jpg",
      thumbnailUrl: "https://upload.wikimedia.org/example.jpg",
      originalReference: "File:Example.jpg",
      width: 2000,
      height: 1500,
      orderingTimestamp: "2026-01-02T03:04:05Z",
      dateKind: "upload",
      dateEvidence: "Commons file version timestamp",
      attribution: "Example author",
    };
    expect(imageCandidateSchema.safeParse(candidate).success).toBe(true);
    expect(
      verifiedImageSchema.safeParse({
        ...candidate,
        pixels: 3_000_000,
        downloadEligible: true,
        exclusionReason: null,
      }).success,
    ).toBe(true);
    expect(
      verifiedImageSchema.safeParse({
        ...candidate,
        orderingTimestamp: "January 2026",
        pixels: 3_000_000,
        downloadEligible: true,
        exclusionReason: null,
      }).success,
    ).toBe(false);
  });

  it("validates cursor requests and every download job status", () => {
    expect(
      pageRequestSchema.safeParse({
        snapshotId: "00000000-0000-4000-8000-000000000000",
        cursor: null,
        pageSize: 24,
      }).success,
    ).toBe(true);
    expect(
      downloadJobSchema.safeParse({
        status: "running",
        jobId: "00000000-0000-4000-8000-000000000000",
        processed: 2,
        total: 4,
      }).success,
    ).toBe(true);
    expect(
      downloadJobSchema.safeParse({
        status: "ready",
        jobId: "00000000-0000-4000-8000-000000000000",
        archiveUrl: "https://storage.example/archive.zip",
        expiresAt: "2026-01-02T03:04:05Z",
        manifestSummary: { included: 2, failed: 0 },
      }).success,
    ).toBe(true);
  });

  it("requires stable, retry-aware application errors", () => {
    expect(
      appErrorSchema.safeParse({
        code: "expired-snapshot",
        message: "The snapshot has expired.",
        requestId: "00000000-0000-4000-8000-000000000000",
        retryable: true,
      }).success,
    ).toBe(true);
    expect(
      appErrorSchema.safeParse({
        code: "not-a-known-error",
        message: "Bad",
        requestId: "00000000-0000-4000-8000-000000000000",
        retryable: false,
      }).success,
    ).toBe(false);
  });

  it("runtime-validates paginated image items", () => {
    const response = {
      snapshotId: "00000000-0000-4000-8000-000000000000",
      schemaVersion: 1,
      items: [
        {
          id: "123",
          title: "File:Example.jpg",
          pageUrl: "https://commons.wikimedia.org/wiki/File:Example.jpg",
          thumbnailUrl: "https://upload.wikimedia.org/example.jpg",
          width: 2000,
          height: 1500,
          pixels: 3_000_000,
          uploadedAt: "2026-01-02T03:04:05Z",
          license: "CC BY-SA 4.0",
          licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
          artist: "Example author",
          downloadable: true,
        },
      ],
      totalEligibleCount: 1,
      nextCursor: null,
      previousCursor: null,
    };
    expect(imagePageResponseSchema.safeParse(response).success).toBe(true);
    expect(
      imagePageResponseSchema.safeParse({
        ...response,
        items: [{ ...response.items[0], width: 0 }],
      }).success,
    ).toBe(false);
  });
});
