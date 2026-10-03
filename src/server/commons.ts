import type {
  ImageResult,
  LocationInput,
  SearchResponseData,
} from "../lib/contracts";

const API_URL = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT = "LocationImageExplorer/1.0 (location image browser)";
const MAX_RESULTS = 200;
const PAGE_SIZE = 50;

interface CommonsImageInfo {
  width?: number;
  height?: number;
  timestamp?: string;
  url?: string;
  thumburl?: string;
  descriptionurl?: string;
  extmetadata?: Record<string, { value?: string }>;
}

interface CommonsPage {
  pageid?: number;
  title?: string;
  imageinfo?: CommonsImageInfo[];
}

interface CommonsResponse {
  query?: { pages?: Record<string, CommonsPage> };
  continue?: { [key: string]: string | number };
  error?: { info?: string };
}

function cleanMarkup(value: string | undefined): string | null {
  if (!value) return null;
  const plain = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#0*39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  return plain || null;
}

function isReusableLicense(license: string | null): boolean {
  if (!license) return false;
  return /^(?:CC0|Public domain|CC BY(?:-SA)?(?:\s|$)|GNU Free Documentation License)/i.test(
    license,
  );
}

function imageFromPage(page: CommonsPage): ImageResult | null {
  const info = page.imageinfo?.[0];
  if (!info || !page.title || !Number.isInteger(page.pageid)) return null;
  const metadata = info.extmetadata ?? {};
  const license = cleanMarkup(
    metadata.LicenseShortName?.value ?? metadata.License?.value,
  );
  const width = info.width;
  const height = info.height;
  const timestamp = info.timestamp;
  const thumbnailUrl = info.thumburl;
  if (
    !thumbnailUrl ||
    !timestamp ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  const verifiedWidth = width;
  const verifiedHeight = height;
  const parsedDate = new Date(timestamp);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.getTime() > Date.now() + 86_400_000
  )
    return null;

  return {
    id: String(page.pageid),
    title: page.title,
    pageUrl:
      info.descriptionurl ??
      `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`,
    thumbnailUrl,
    width: verifiedWidth,
    height: verifiedHeight,
    pixels: verifiedWidth * verifiedHeight,
    uploadedAt: parsedDate.toISOString(),
    license,
    licenseUrl: cleanMarkup(metadata.LicenseUrl?.value),
    artist: cleanMarkup(metadata.Artist?.value ?? metadata.Credit?.value),
    downloadable: isReusableLicense(license) && Boolean(info.url),
  };
}

async function requestCommons(
  parameters: URLSearchParams,
): Promise<CommonsResponse> {
  const url = new URL(API_URL);
  parameters.set("format", "json");
  parameters.set("formatversion", "2");
  parameters.set("origin", "*");
  url.search = parameters.toString();

  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`Wikimedia Commons returned HTTP ${response.status}.`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null)
    throw new Error("Wikimedia Commons returned an invalid response.");
  const data = body as CommonsResponse;
  if (data.error)
    throw new Error(data.error.info ?? "Wikimedia Commons search failed.");
  return data;
}

export function normalizeLocationInput(input: LocationInput): string {
  const raw = input.kind === "name" ? input.query : input.url;
  if (!/^https?:\/\//i.test(raw)) return raw.trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a valid location name or Google Maps URL.");
  }

  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !["google.com", "www.google.com", "maps.google.com"].includes(host) ||
    !url.pathname.startsWith("/maps")
  ) {
    throw new Error(
      "Use an https://www.google.com/maps/... location URL. Short links are not followed for safety.",
    );
  }

  const query = url.searchParams.get("q") ?? url.searchParams.get("query");
  if (query?.trim()) return query.trim();

  const coordinates =
    url.href.match(/@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/) ??
    url.href.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (coordinates) return `${coordinates[1]}, ${coordinates[2]}`;

  const pathLocation = url.pathname
    .split("/")
    .find(
      (part) => part.length > 2 && !["maps", "place", "search"].includes(part),
    );
  if (pathLocation)
    return decodeURIComponent(pathLocation.replaceAll("+", " "));
  throw new Error(
    "This Maps URL does not contain a searchable location. Try a location name or a URL with a place name.",
  );
}

export async function searchCommons(
  location: LocationInput,
  minPixels: number,
): Promise<SearchResponseData> {
  const query = normalizeLocationInput(location);
  const fetchedPages: CommonsPage[] = [];
  let continuation: CommonsResponse["continue"];
  let capped = false;

  do {
    const parameters = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: `filetype:bitmap ${query}`,
      gsrnamespace: "6",
      gsrlimit: String(PAGE_SIZE),
      prop: "imageinfo",
      iiprop: "url|size|timestamp|extmetadata",
      iiurlwidth: "900",
    });
    if (continuation) {
      for (const [key, value] of Object.entries(continuation))
        parameters.set(key, String(value));
    }
    const response = await requestCommons(parameters);
    fetchedPages.push(...Object.values(response.query?.pages ?? {}));
    continuation = response.continue;
    if (fetchedPages.length >= MAX_RESULTS && continuation) {
      capped = true;
      break;
    }
  } while (continuation);

  let undatedCount = 0;
  let belowThresholdCount = 0;
  let missingDimensionsCount = 0;
  let downloadRestrictedCount = 0;
  const results: ImageResult[] = [];
  const seenIds = new Set<string>();

  for (const page of fetchedPages) {
    const info = page.imageinfo?.[0];
    if (!info?.timestamp || Number.isNaN(new Date(info.timestamp).getTime())) {
      undatedCount += 1;
      continue;
    }
    if (
      !info.width ||
      !info.height ||
      !Number.isSafeInteger(info.width * info.height)
    ) {
      missingDimensionsCount += 1;
      continue;
    }
    if (info.width * info.height <= minPixels) {
      belowThresholdCount += 1;
      continue;
    }
    const image = imageFromPage(page);
    if (!image || !image.uploadedAt) {
      undatedCount += 1;
      continue;
    }
    if (seenIds.has(image.id)) continue;
    seenIds.add(image.id);
    if (!image.downloadable) downloadRestrictedCount += 1;
    results.push(image);
  }

  results.sort(
    (first, second) =>
      Date.parse(second.uploadedAt ?? "") -
        Date.parse(first.uploadedAt ?? "") || first.id.localeCompare(second.id),
  );
  return {
    query,
    minPixels,
    results,
    fetchedCount: fetchedPages.length,
    undatedCount,
    belowThresholdCount,
    missingDimensionsCount,
    downloadRestrictedCount,
    capped,
    provider: "commons",
  };
}

export async function fetchDownloadableOriginal(
  title: string,
  minPixels: number,
): Promise<{ buffer: Buffer; image: ImageResult }> {
  const parameters = new URLSearchParams({
    action: "query",
    titles: title,
    prop: "imageinfo",
    iiprop: "url|size|timestamp|extmetadata",
  });
  const data = await requestCommons(parameters);
  const page = Object.values(data.query?.pages ?? {}).find(
    (candidate) => candidate.title === title,
  );
  const image = page && page.pageid ? imageFromPage(page) : null;
  const originalUrl = page?.imageinfo?.[0]?.url;
  if (
    !image ||
    !image.downloadable ||
    image.pixels <= minPixels ||
    !originalUrl
  ) {
    throw new Error(`Image is no longer eligible for download: ${title}`);
  }

  const parsedUrl = new URL(originalUrl);
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "upload.wikimedia.org"
  ) {
    throw new Error(
      "The image source is not an approved Wikimedia upload host.",
    );
  }

  const response = await fetch(parsedUrl, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(`Could not retrieve ${title} (HTTP ${response.status}).`);
  const mimeType =
    response.headers.get("content-type")?.split(";")[0]?.trim() ??
    "application/octet-stream";
  if (!mimeType.startsWith("image/"))
    throw new Error(`Unexpected content type for ${title}.`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > 8_000_000)
    throw new Error(`${title} exceeds the 8 MB per-image limit.`);
  return { buffer, image };
}
