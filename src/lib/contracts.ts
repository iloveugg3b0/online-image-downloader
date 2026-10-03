import { z } from "zod";

export const locationInputSchema = z.union([
  z.object({
    kind: z.literal("name"),
    query: z.string().trim().min(2).max(300),
  }),
  z.object({ kind: z.literal("google-url"), url: z.string().url().max(2000) }),
]);

export const imageProviderSchema = z.enum([
  "commons",
  "google-places",
  "mapillary",
  "kartaview",
]);

export const searchRequestSchema = z.object({
  location: locationInputSchema,
  minPixels: z.number().int().min(100_000).max(100_000_000),
  source: imageProviderSchema.default("commons"),
});

export const resolvedLocationSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().trim().min(1).max(300),
  providerPlaceId: z.string().min(1).nullable(),
  coordinates: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .nullable(),
  canonicalSourceUrl: z.string().url().nullable(),
});

export const downloadRequestSchema = z.object({
  snapshotId: z.string().uuid(),
  imageIds: z.array(z.string().regex(/^\d+$/)).min(1).max(10),
});

export const verifiedTimestampSchema = z.string().datetime({ offset: true });

export const imageCandidateSchema = z.object({
  id: z.string().min(1),
  provider: z.string().min(1),
  sourcePageUrl: z.string().url(),
  thumbnailUrl: z.string().url(),
  originalReference: z.string().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  orderingTimestamp: z.string().nullable(),
  dateKind: z.enum(["upload", "publication", "capture", "unknown"]),
  dateEvidence: z.string().nullable(),
  attribution: z.string().nullable(),
});

export const verifiedImageSchema = imageCandidateSchema.extend({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  pixels: z.number().int().positive(),
  orderingTimestamp: verifiedTimestampSchema,
  dateKind: z.enum(["upload", "publication", "capture"]),
  dateEvidence: z.string().min(1),
  downloadEligible: z.boolean(),
  exclusionReason: z
    .enum([
      "missing-date",
      "missing-dimensions",
      "below-threshold",
      "forbidden",
    ])
    .nullable(),
});

export const pageRequestSchema = z.object({
  snapshotId: z.string().uuid(),
  cursor: z.string().min(1).max(512).nullable(),
  pageSize: z.number().int().min(1).max(100),
});

export const imageResultSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  pageUrl: z.string().url(),
  thumbnailUrl: z.string().url(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  pixels: z.number().int().positive(),
  uploadedAt: verifiedTimestampSchema.nullable(),
  capturedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  license: z.string().nullable(),
  licenseUrl: z.string().url().nullable(),
  artist: z.string().nullable(),
  downloadable: z.boolean(),
});

export const imagePageResponseSchema = z.object({
  snapshotId: z.string().uuid(),
  schemaVersion: z.literal(1),
  items: z.array(imageResultSchema),
  totalEligibleCount: z.number().int().nonnegative(),
  nextCursor: z.string().min(1).max(512).nullable(),
  previousCursor: z.string().min(1).max(512).nullable(),
});

export const downloadJobSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("queued"), jobId: z.string().uuid() }),
  z.object({
    status: z.literal("running"),
    jobId: z.string().uuid(),
    processed: z.number().int().nonnegative(),
    total: z.number().int().positive(),
  }),
  z.object({
    status: z.literal("ready"),
    jobId: z.string().uuid(),
    archiveUrl: z.string().url(),
    expiresAt: verifiedTimestampSchema,
    manifestSummary: z.object({
      included: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
    }),
  }),
  z.object({
    status: z.literal("failed"),
    jobId: z.string().uuid(),
    error: z.string().min(1),
  }),
  z.object({ status: z.literal("cancelled"), jobId: z.string().uuid() }),
  z.object({ status: z.literal("expired"), jobId: z.string().uuid() }),
]);

export const appErrorSchema = z.object({
  code: z.enum([
    "validation",
    "ambiguous-location",
    "unsupported-source",
    "quota",
    "timeout",
    "forbidden-download",
    "expired-snapshot",
    "internal",
  ]),
  message: z.string().min(1),
  requestId: z.string().uuid(),
  retryable: z.boolean(),
  fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
});

export const apiErrorResponseSchema = z.object({
  error: appErrorSchema,
});

export type SearchRequest = z.infer<typeof searchRequestSchema>;
export type LocationInput = z.infer<typeof locationInputSchema>;
export type ResolvedLocation = z.infer<typeof resolvedLocationSchema>;
export type ImageCandidate = z.infer<typeof imageCandidateSchema>;
export type VerifiedImage = z.infer<typeof verifiedImageSchema>;
export type PageRequest = z.infer<typeof pageRequestSchema>;
export type ImagePageResponse = z.infer<typeof imagePageResponseSchema>;
export type DownloadJob = z.infer<typeof downloadJobSchema>;
export type AppError = z.infer<typeof appErrorSchema>;
export type Result<T, E = AppError> =
  { ok: true; value: T } | { ok: false; error: E };

export interface ImageResult {
  id: string;
  title: string;
  pageUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  pixels: number;
  uploadedAt: string | null;
  capturedDate?: string;
  license: string | null;
  licenseUrl: string | null;
  artist: string | null;
  downloadable: boolean;
}

export interface SearchResponse {
  snapshotId: string;
  snapshotExpiresAt: string;
  query: string;
  minPixels: number;
  results: ImageResult[];
  fetchedCount: number;
  undatedCount: number;
  belowThresholdCount: number;
  missingDimensionsCount: number;
  downloadRestrictedCount: number;
  capped: boolean;
  provider: z.infer<typeof imageProviderSchema>;
}

export type SearchResponseData = Omit<
  SearchResponse,
  "snapshotId" | "snapshotExpiresAt"
>;
