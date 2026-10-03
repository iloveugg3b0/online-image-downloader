# Fieldnotes / Image Archive

This is a Next.js App Router application for bounded, date-ordered image
research using the Wikimedia Commons Action API.

## Local setup

1. Copy `.env.example` to `.env.local`.
2. Run `npm install`.
3. Run `npm run dev` and open `http://localhost:3000`.

Useful checks:

- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm run test`

## Provider and date policy

The application intentionally does not scrape Google Images. When
`GOOGLE_MAPS_API_KEY` is configured, it can use Google Places Photos for
matched-place photo browsing, but not as a chronology source. Google Places Photos provides place
photo resources, dimensions capped by the requested media size, and required
author attributions when present, but does not provide a verified upload or
capture timestamp for strict ordering. It also has caching and usage
restrictions.

Wikimedia Commons remains the default local provider and is used through its documented MediaWiki Action API. The
application uses the file version timestamp as the ordering timestamp, the
API's original width and height as dimension metadata, and each file's
license/artist fields for display and manifest attribution. A Commons search
is relevance-ranked and is therefore treated as a bounded search snapshot,
not exhaustive coverage of all images for a place. Results are sorted only
after the bounded retrieval completes, newest upload first, with the file ID
as a deterministic tie-breaker.

The search query is a text match or a parsed Google Maps place/query URL. It
does not prove that an image depicts the exact location. Missing dates or
dimensions are excluded and counted separately. The strict resolution rule
is `width * height > minPixels`; the default is 2,000,000 pixels.

## Download and storage status

Downloads are limited to files whose Commons metadata indicates a reusable
license and are resolved server-side from a short-lived, session-owned
snapshot. The ZIP includes a machine-readable manifest with source and
attribution data. Local development uses a bounded in-memory snapshot store.

Production persistence, background jobs, private object storage, cleanup,
authentication, quotas, and operational metrics still require a deployment
decision and are intentionally not represented as complete by the local
adapter.

The route handlers validate environment configuration before processing
requests. Local development defaults to the in-memory adapter. Production
configuration requires `DATABASE_URL`, `REDIS_URL`,
`OBJECT_STORAGE_BUCKET`, and `OBJECT_STORAGE_ENDPOINT`, plus positive snapshot
and download limits.

Google Custom Search JSON API is not a general Google Images API and is closed
to new customers. The Google integration uses Places Text Search plus Place
Photos instead. It requires `GOOGLE_MAPS_API_KEY`, an enabled Places API (New)
project, billing, and the required Google attribution. Google photo results
are view-only, have no verified upload timestamp, and are excluded from the
strict newest-to-oldest Commons chronology.

## References

- [MediaWiki Imageinfo API](https://www.mediawiki.org/wiki/API:Imageinfo)
- [MediaWiki Search API](https://www.mediawiki.org/wiki/API:Search)
- [Wikimedia Commons reuse guidance](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)
- [Google Places Photos](https://developers.google.com/maps/documentation/places/web-service/place-photos)
