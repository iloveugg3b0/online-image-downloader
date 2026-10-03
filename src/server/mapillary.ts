import type {
  ImageResult,
  LocationInput,
  SearchResponseData,
} from "../lib/contracts";
import { normalizeLocationInput } from "./commons";
import { parseServerConfig } from "./config";
import {
  coordinatesFromInput,
  resolveCoordinates,
  type Coordinates,
} from "./locations";

const MAPILLARY_URL = "https://graph.mapillary.com/images";
const USER_AGENT = "LocationImageExplorer/1.0 (location image browser)";
const SEARCH_RADIUS_METERS = 100;
const MAX_RESULTS = 4;

interface MapillaryCreator {
  username?: string;
}

interface MapillaryImage {
  id?: string;
  captured_at?: number;
  thumb_1024_url?: string;
  width?: number;
  height?: number;
  creator?: MapillaryCreator;
}

interface MapillaryResponse {
  data?: MapillaryImage[];
}

function getAccessToken(): string {
  const token = parseServerConfig().MAPILLARY_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new Error(
      "Mapillary is not configured. Add MAPILLARY_ACCESS_TOKEN to .env.local.",
    );
  }
  return token;
}

function boundingBox({ latitude, longitude }: Coordinates): string {
  const latitudeDelta = SEARCH_RADIUS_METERS / 111_000;
  const longitudeDelta =
    SEARCH_RADIUS_METERS /
    (111_000 * Math.max(0.1, Math.cos((latitude * Math.PI) / 180)));
  return [
    longitude - longitudeDelta,
    latitude - latitudeDelta,
    longitude + longitudeDelta,
    latitude + latitudeDelta,
  ].join(",");
}

async function searchImages(
  coordinates: Coordinates,
  accessToken: string,
): Promise<MapillaryImage[]> {
  const url = new URL(MAPILLARY_URL);
  url.search = new URLSearchParams({
    fields: "id,captured_at,thumb_1024_url,width,height",
    bbox: boundingBox(coordinates),
    limit: String(MAX_RESULTS),
  }).toString();
  const response = await fetch(url, {
    headers: {
      Authorization: `OAuth ${accessToken}`,
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as {
      error?: { code?: number; message?: string };
    } | null;
    if (
      response.status === 401 ||
      response.status === 403 ||
      errorBody?.error?.code === 190
    )
      throw new Error(
        "Mapillary rejected the access token. Create a client token in the Mapillary developer dashboard, paste the complete token into MAPILLARY_ACCESS_TOKEN in .env.local, then restart the dev server.",
      );
    if (errorBody?.error?.message)
      throw new Error(
        `Mapillary rejected the request: ${errorBody.error.message}`,
      );
    throw new Error(`Mapillary returned HTTP ${response.status}.`);
  }
  const body = (await response.json()) as MapillaryResponse;
  return body.data ?? [];
}

export async function searchMapillary(
  location: LocationInput,
  minPixels: number,
): Promise<SearchResponseData> {
  const query = normalizeLocationInput(location);
  const coordinates =
    coordinatesFromInput(location) ?? (await resolveCoordinates(query));
  const images = await searchImages(coordinates, getAccessToken());
  let belowThresholdCount = 0;
  let missingDimensionsCount = 0;
  let undatedCount = 0;
  const results: ImageResult[] = [];

  for (const image of images) {
    const width = image.width;
    const height = image.height;
    if (
      !image.id ||
      typeof width !== "number" ||
      typeof height !== "number" ||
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
    const capturedAt = image.captured_at ? new Date(image.captured_at) : null;
    if (!capturedAt || Number.isNaN(capturedAt.getTime())) {
      undatedCount += 1;
      continue;
    }
    const thumbnailUrl = image.thumb_1024_url;
    if (!thumbnailUrl) {
      missingDimensionsCount += 1;
      continue;
    }
    results.push({
      id: image.id,
      title: "Mapillary street image",
      pageUrl:
        `https://www.mapillary.com/app/?focus=photo& photo=${image.id}`.replace(
          "& photo",
          "&photo",
        ),
      thumbnailUrl,
      width,
      height,
      pixels,
      uploadedAt: capturedAt.toISOString(),
      license: "Mapillary",
      licenseUrl: "https://www.mapillary.com/terms",
      artist: image.creator?.username ?? null,
      downloadable: false,
    });
  }

  results.sort((left, right) => {
    const leftTime = left.uploadedAt ? Date.parse(left.uploadedAt) : 0;
    const rightTime = right.uploadedAt ? Date.parse(right.uploadedAt) : 0;
    return rightTime - leftTime || left.id.localeCompare(right.id);
  });

  return {
    query,
    minPixels,
    results,
    fetchedCount: images.length,
    undatedCount,
    belowThresholdCount,
    missingDimensionsCount,
    downloadRestrictedCount: results.length,
    capped: images.length >= MAX_RESULTS,
    provider: "mapillary",
  };
}
