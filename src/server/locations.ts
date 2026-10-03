import { z } from "zod";
import type { LocationInput } from "../lib/contracts";
import { normalizeLocationInput } from "./commons";

export interface Coordinates {
  latitude: number;
  longitude: number;
}
const coordinatesSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const geocoderSchema = z.array(z.object({ lat: z.string(), lon: z.string() }));
const cache = new Map<
  string,
  { expiresAt: number; coordinates: Coordinates }
>();
const pending = new Map<string, Promise<Coordinates>>();
let queue: Promise<unknown> = Promise.resolve();
let lastStartedAt = 0;

export function coordinatesFromInput(input: LocationInput): Coordinates | null {
  const query = normalizeLocationInput(input);
  const match =
    input.kind === "google-url"
      ? (input.url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ??
        input.url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) ??
        query.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/))
      : query.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const result = coordinatesSchema.safeParse({
    latitude: Number(match[1]),
    longitude: Number(match[2]),
  });
  if (!result.success)
    throw new Error("Coordinates are outside the supported range.");
  return result.data;
}

export function resolveCoordinates(query: string): Promise<Coordinates> {
  const key = query.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now())
    return Promise.resolve(cached.coordinates);
  const existing = pending.get(key);
  if (existing) return existing;
  if (pending.size >= 10)
    return Promise.reject(
      new Error("Location lookup is busy. Please try again shortly."),
    );
  const lookup = queue.then(async () => {
    const delay = Math.max(0, 1_100 - (Date.now() - lastStartedAt));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    lastStartedAt = Date.now();
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q: query,
      format: "jsonv2",
      limit: "1",
    }).toString();
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent":
          "LocationImageExplorer/1.0 (local location image browser)",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!response.ok)
      throw new Error(`Location lookup returned HTTP ${response.status}.`);
    const body = geocoderSchema.parse(await response.json());
    const first = body[0];
    const result = coordinatesSchema.safeParse({
      latitude: Number(first?.lat),
      longitude: Number(first?.lon),
    });
    if (!first || !result.success)
      throw new Error(`No coordinates found for "${query}".`);
    cache.set(key, {
      expiresAt: Date.now() + 86_400_000,
      coordinates: result.data,
    });
    while (cache.size > 500) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
    return result.data;
  });
  queue = lookup.catch(() => undefined);
  pending.set(key, lookup);
  void lookup.finally(() => pending.delete(key)).catch(() => undefined);
  return lookup;
}
