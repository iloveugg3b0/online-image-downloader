import type {
  ImageResult,
  LocationInput,
  SearchResponseData,
} from "../lib/contracts";
import { normalizeLocationInput } from "./commons";
import { coordinatesFromInput, resolveCoordinates } from "./locations";
import { z } from "zod";

const KARTAVIEW_URL = "https://api.openstreetcam.org/2.0/photo/";
const MAX_RESULTS = 100;
const SEARCH_RADIUS_METERS = 250;

const photoSchema = z.object({
  id: z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]),
  sequenceId: z.union([
    z.string().regex(/^\d+$/),
    z.number().int().nonnegative(),
  ]),
  sequenceIndex: z.union([
    z.string().regex(/^\d+$/),
    z.number().int().nonnegative(),
  ]),
  name: z.string().nullish(),
  width: z.union([z.string(), z.number()]).nullish(),
  height: z.union([z.string(), z.number()]).nullish(),
  shotDate: z.string().nullish(),
  imageThUrl: z.string().nullish(),
  imageLthUrl: z.string().nullish(),
  fileurlTh: z.string().nullish(),
  distance: z.union([z.string(), z.number()]).optional(),
});
const emptyResponseSchema = z.object({
  status: z.object({
    apiCode: z.literal(601),
    httpCode: z.literal(200),
    result: z.null(),
  }),
});
const responseSchema = z.object({
  status: z.object({ apiCode: z.literal(600) }),
  result: z.object({
    data: z.array(z.unknown()),
    hasMoreData: z.boolean().optional(),
  }),
});

function parseProviderDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(
      value,
    )
  )
    return null;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === day &&
    day <= new Date().toISOString().slice(0, 10)
    ? day
    : null;
}

async function fetchNearbyPhotos(latitude: number, longitude: number) {
  const url = new URL(KARTAVIEW_URL);
  url.search = new URLSearchParams({
    lat: String(latitude),
    lng: String(longitude),
    radius: String(SEARCH_RADIUS_METERS),
    zoomLevel: "18",
    itemsPerPage: String(MAX_RESULTS),
    page: "1",
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`KartaView returned HTTP ${response.status}.`);
  const payload: unknown = await response.json();
  if (emptyResponseSchema.safeParse(payload).success) {
    return { photos: [], hasMoreData: false };
  }
  const body = responseSchema.safeParse(payload);
  if (!body.success) throw new Error("KartaView returned an invalid response.");
  return {
    photos: body.data.result.data.slice(0, MAX_RESULTS),
    hasMoreData:
      body.data.result.hasMoreData === true ||
      body.data.result.data.length >= MAX_RESULTS,
  };
}

export async function searchKartaView(
  location: LocationInput,
  minPixels: number,
): Promise<SearchResponseData> {
  const query = normalizeLocationInput(location);
  const coordinates =
    coordinatesFromInput(location) ?? (await resolveCoordinates(query));

  const { photos, hasMoreData } = await fetchNearbyPhotos(
    coordinates.latitude,
    coordinates.longitude,
  );
  let belowThresholdCount = 0;
  let missingDimensionsCount = 0;
  let undatedCount = 0;
  const results: ImageResult[] = [];

  const seen = new Set<string>();
  for (const rawPhoto of photos) {
    const parsed = photoSchema.safeParse(rawPhoto);
    if (!parsed.success) {
      missingDimensionsCount += 1;
      continue;
    }
    const photo = parsed.data;
    const id = String(photo.id);
    if (seen.has(id)) continue;
    seen.add(id);
    if (
      photo.distance !== undefined &&
      (!Number.isFinite(Number(photo.distance)) ||
        Number(photo.distance) < 0 ||
        Number(photo.distance) > SEARCH_RADIUS_METERS)
    )
      continue;
    const width = Number(photo.width);
    const height = Number(photo.height);
    if (
      photo.id === undefined ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width <= 0 ||
      height <= 0
    ) {
      missingDimensionsCount += 1;
      continue;
    }
    const pixels = width * height;
    if (!Number.isSafeInteger(pixels)) {
      missingDimensionsCount += 1;
      continue;
    }
    if (pixels <= minPixels) {
      belowThresholdCount += 1;
      continue;
    }
    const capturedAt = parseProviderDate(photo.shotDate);
    if (!capturedAt) {
      undatedCount += 1;
      continue;
    }
    const thumbnailUrl =
      photo.imageLthUrl ?? photo.imageThUrl ?? photo.fileurlTh;
    const thumbnail = thumbnailUrl ? URL.parse(thumbnailUrl) : null;
    if (
      !thumbnail ||
      thumbnail.protocol !== "https:" ||
      thumbnail.username ||
      thumbnail.password ||
      !(
        thumbnail.hostname === "cdn.kartaview.org" ||
        /^storage\d+\.openstreetcam\.org$/.test(thumbnail.hostname)
      )
    ) {
      missingDimensionsCount += 1;
      continue;
    }
    results.push({
      id,
      title: photo.name || `KartaView street image ${id}`,
      pageUrl: `https://kartaview.org/details/${photo.sequenceId}/${photo.sequenceIndex}`,
      thumbnailUrl: thumbnail.href,
      width,
      height,
      pixels,
      uploadedAt: null,
      capturedDate: capturedAt,
      license: "KartaView",
      licenseUrl: "https://kartaview.org/terms",
      artist: null,
      downloadable: false,
    });
  }

  results.sort((left, right) => {
    const byDate = (right.capturedDate ?? "").localeCompare(
      left.capturedDate ?? "",
    );
    return byDate || left.id.localeCompare(right.id);
  });

  return {
    query,
    minPixels,
    results,
    fetchedCount: photos.length,
    undatedCount,
    belowThresholdCount,
    missingDimensionsCount,
    downloadRestrictedCount: results.length,
    capped: hasMoreData || photos.length >= MAX_RESULTS,
    provider: "kartaview",
  };
}
