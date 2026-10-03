import type {
  ImageResult,
  LocationInput,
  SearchResponseData,
} from "../lib/contracts";
import { normalizeLocationInput } from "./commons";
import { parseServerConfig } from "./config";

const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
const PHOTO_URL = "https://places.googleapis.com/v1/";
const USER_AGENT = "LocationImageExplorer/1.0 (Google Places photo browser)";

interface GoogleAttribution {
  displayName?: string;
  uri?: string;
}

interface GooglePhoto {
  name?: string;
  widthPx?: number;
  heightPx?: number;
  authorAttributions?: GoogleAttribution[];
}

interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  googleMapsUri?: string;
  photos?: GooglePhoto[];
}

interface PlacesResponse {
  places?: GooglePlace[];
}

function getApiKey(): string {
  const key = parseServerConfig().GOOGLE_MAPS_API_KEY;
  if (!key) {
    throw new Error(
      "Google Places is not configured. Add GOOGLE_MAPS_API_KEY to .env.local and enable Places API (New).",
    );
  }
  return key;
}

function photoProxyUrl(query: string, photoIndex: number): string {
  const params = new URLSearchParams({ q: query, i: String(photoIndex) });
  return `/api/google-photo?${params.toString()}`;
}

async function searchPlace(
  query: string,
  apiKey: string,
): Promise<GooglePlace> {
  const response = await fetch(PLACES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.photos",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: "ja",
      regionCode: "JP",
      pageSize: 1,
    }),
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error(
        "Google Places rejected the request. Check API key, billing, and API restrictions.",
      );
    }
    throw new Error(`Google Places returned HTTP ${response.status}.`);
  }
  const body = (await response.json()) as PlacesResponse;
  const place = body.places?.[0];
  if (!place?.id)
    throw new Error(`Google Places found no location for “${query}”.`);
  return place;
}

export async function searchGooglePlaces(
  location: LocationInput,
  minPixels: number,
): Promise<SearchResponseData> {
  const query = normalizeLocationInput(location);
  const place = await searchPlace(query, getApiKey());
  const photos = place.photos ?? [];
  const results: ImageResult[] = [];
  let belowThresholdCount = 0;
  let missingDimensionsCount = 0;

  photos.forEach((photo, index) => {
    const width = photo.widthPx;
    const height = photo.heightPx;
    if (
      !photo.name ||
      typeof width !== "number" ||
      typeof height !== "number" ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width <= 0 ||
      height <= 0
    ) {
      missingDimensionsCount += 1;
      return;
    }
    const pixels = width * height;
    if (!Number.isSafeInteger(pixels) || pixels <= minPixels) {
      belowThresholdCount += 1;
      return;
    }
    const attribution = photo.authorAttributions?.[0];
    results.push({
      id: `${place.id}-${index}`,
      title: place.displayName?.text ?? query,
      pageUrl:
        place.googleMapsUri ??
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
      thumbnailUrl: photoProxyUrl(query, index),
      width,
      height,
      pixels,
      uploadedAt: null,
      license: null,
      licenseUrl: attribution?.uri ?? null,
      artist: attribution?.displayName ?? null,
      downloadable: false,
    });
  });

  return {
    query,
    minPixels,
    results,
    fetchedCount: photos.length,
    undatedCount: results.length,
    belowThresholdCount,
    missingDimensionsCount,
    downloadRestrictedCount: results.length,
    capped: photos.length >= 10,
    provider: "google-places",
  };
}

export async function fetchGooglePhoto(
  query: string,
  photoIndex: number,
): Promise<Response> {
  if (!Number.isInteger(photoIndex) || photoIndex < 0 || photoIndex > 9) {
    throw new Error("Invalid Google photo index.");
  }
  const place = await searchPlace(query, getApiKey());
  const photoName = place.photos?.[photoIndex]?.name;
  if (!photoName || !photoName.startsWith("places/")) {
    throw new Error("Google photo is no longer available.");
  }
  const response = await fetch(
    `${PHOTO_URL}${photoName}/media?maxHeightPx=1600&maxWidthPx=1600`,
    {
      headers: { "X-Goog-Api-Key": getApiKey(), "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(12_000),
    },
  );
  if (!response.ok)
    throw new Error(`Google Place Photo returned HTTP ${response.status}.`);
  return response;
}
