"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Image as ImageIcon,
  LoaderCircle,
  MapPin,
  X,
} from "lucide-react";
import type { ImageResult, SearchResponse } from "../lib/contracts";

const PAGE_SIZE_OPTIONS = [12, 24, 48];
const DEFAULT_PAGE_SIZE = 12;
const providerNames: Record<SearchResponse["provider"], string> = {
  commons: "Wikimedia Commons",
  "google-places": "Google Places",
  mapillary: "Mapillary",
  kartaview: "KartaView",
};
function formatPixels(pixels: number): string {
  return `${(pixels / 1_000_000).toFixed(1)} MP`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default function Home() {
  const [location, setLocation] = useState("");
  const [source, setSource] = useState<SearchResponse["provider"]>("commons");
  const [thresholdMp, setThresholdMp] = useState("2");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState<ImageResult | null>(null);
  const searchController = useRef<AbortController | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);

  const threshold = Math.round(Number(thresholdMp) * 1_000_000);
  const pageCount = data ? Math.ceil(data.results.length / pageSize) : 0;
  const visible = useMemo(
    () => data?.results.slice(page * pageSize, (page + 1) * pageSize) ?? [],
    [data, page, pageSize],
  );
  const selectedCount = selected.size;
  const allVisibleSelected =
    visible.some((image) => image.downloadable) &&
    visible
      .filter((image) => image.downloadable)
      .every((image) => selected.has(image.id));
  const someVisibleSelected = visible.some((image) => selected.has(image.id));

  useEffect(() => {
    if (pageCount > 0 && page >= pageCount) {
      setPage(pageCount - 1);
    }
  }, [page, pageCount]);

  useEffect(() => {
    if (data) resultsHeadingRef.current?.focus();
  }, [data, page, pageSize]);

  async function runSearch(
    queryLocation: string,
    queryThresholdMp: string,
    querySource: SearchResponse["provider"] = source,
  ) {
    if (querySource === "kartaview") {
      const coordinates = queryLocation
        .trim()
        .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (
        !coordinates ||
        Math.abs(Number(coordinates[1])) > 90 ||
        Math.abs(Number(coordinates[2])) > 180
      ) {
        setError(
          "Enter latitude, longitude: latitude must be between -90 and 90, and longitude between -180 and 180.",
        );
        return;
      }
    }
    const nextThreshold = Math.round(Number(queryThresholdMp) * 1_000_000);
    if (
      !Number.isFinite(nextThreshold) ||
      nextThreshold < 100_000 ||
      nextThreshold > 100_000_000
    ) {
      setError("Choose a threshold between 0.1 and 100 megapixels.");
      return;
    }
    setLoading(true);
    setError("");
    setSelected(new Set());
    setPage(0);
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          location: /^https:\/\//i.test(queryLocation.trim())
            ? { kind: "google-url", url: queryLocation.trim() }
            : { kind: "name", query: queryLocation.trim() },
          minPixels: nextThreshold,
          source: querySource,
        }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Search failed. Please try again.";
        throw new Error(message);
      }
      const result = payload as SearchResponse;
      if (controller.signal.aborted || searchController.current !== controller)
        return;
      setData(result);
      const params = new URLSearchParams(window.location.search);
      params.set("location", queryLocation.trim());
      params.set("mp", String(Number(queryThresholdMp)));
      params.set("source", querySource);
      params.set("snapshot", result.snapshotId);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?${params.toString()}`,
      );
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setData(null);
      setError(
        cause instanceof Error
          ? cause.message
          : "Search failed. Please try again.",
      );
    } finally {
      if (searchController.current === controller) {
        searchController.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedLocation = params.get("location");
    const sharedThreshold = params.get("mp");
    const sharedSource = params.get("source");
    if (
      sharedSource === "commons" ||
      sharedSource === "google-places" ||
      sharedSource === "mapillary" ||
      sharedSource === "kartaview"
    ) {
      setSource(sharedSource);
    }
    if (sharedLocation) {
      setLocation(sharedLocation);
    }
    if (sharedThreshold && Number.isFinite(Number(sharedThreshold))) {
      setThresholdMp(sharedThreshold);
      if (sharedLocation)
        void runSearch(
          sharedLocation,
          sharedThreshold,
          sharedSource === "google-places" ||
            sharedSource === "mapillary" ||
            sharedSource === "kartaview"
            ? sharedSource
            : "commons",
        );
    }
  }, []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runSearch(location, thresholdMp);
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 10) next.add(id);
      return next;
    });
  }

  function toggleVisible() {
    setSelected((current) => {
      const next = new Set(current);
      if (allVisibleSelected) visible.forEach((image) => next.delete(image.id));
      else
        visible
          .filter((image) => image.downloadable)
          .slice(0, Math.max(0, 10 - next.size))
          .forEach((image) => next.add(image.id));
      return next;
    });
  }

  async function downloadSelected() {
    if (!data || selected.size === 0) return;
    setDownloading(true);
    setError("");
    try {
      const titles = data.results
        .filter((image) => selected.has(image.id) && image.downloadable)
        .map((image) => image.id);
      const response = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId: data.snapshotId, imageIds: titles }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json();
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Archive creation failed.";
        throw new Error(message);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "location-images.zip";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Archive creation failed.",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="#top" aria-label="Fieldnotes home">
          <span className="brand-mark">
            <ImageIcon size={17} strokeWidth={1.7} />
          </span>
          FIELDNOTES<span className="wordmark-dot">/</span>ARCHIVE
        </a>
        <div className="topbar-right">
          <span className="live-dot" /> OPEN COLLECTION{" "}
          <span className="topbar-index">
            ISSUE 001 <span>·</span> 2026
          </span>
        </div>
      </header>

      <section className="masthead" id="top">
        <div className="masthead-copy">
          <p className="eyebrow">
            <span>01</span> PLACE-BASED IMAGE RESEARCH
          </p>
          <h1>
            Places, <em>in focus.</em>
          </h1>
          <p className="intro">
            A considered archive of high-resolution photography, ordered by the
            moment it entered the collection.
          </p>
        </div>
        <div className="masthead-note">
          <span className="note-rule" />
          <p>
            SEARCHING
            <br />
            {providerNames[source].toUpperCase()}
          </p>
          <span className="note-small">
            {source === "google-places"
              ? "Relevance-ranked place photos"
              : source === "commons"
                ? "Upload date verified"
                : "Nearby street imagery"}
            <br />
            {source === "google-places"
              ? "Google attribution shown where required"
              : source === "commons"
                ? "Open-license files only"
                : "Capture dates · view only"}
          </span>
        </div>
      </section>

      <section className="search-panel" aria-label="Image search">
        <form onSubmit={search}>
          <label className="location-field">
            <span className="field-label">
              {source === "kartaview"
                ? "LATITUDE, LONGITUDE"
                : "LOCATION / MAPS LINK"}
            </span>
            <span className="input-row">
              <MapPin size={17} aria-hidden="true" />
              <input
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder={
                  source === "kartaview"
                    ? "35.0116, 135.7681"
                    : "A place, city, or Google Maps URL"
                }
                aria-label={
                  source === "kartaview"
                    ? "Latitude, longitude"
                    : "Location name or Google Maps URL"
                }
                aria-describedby={
                  source === "kartaview" ? "coordinate-hint" : undefined
                }
                required
                minLength={2}
                maxLength={300}
              />
              <button
                className="search-button"
                type="submit"
                disabled={loading}
              >
                <span>{loading ? "SEARCHING" : "EXPLORE"}</span>
                {loading ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <ArrowUpRight size={17} />
                )}
              </button>
            </span>
            {source === "kartaview" && (
              <span id="coordinate-hint" className="threshold-hint">
                Latitude −90 to 90 · Longitude −180 to 180
              </span>
            )}
          </label>
          <label className="threshold-field">
            <span className="field-label">MINIMUM RESOLUTION</span>
            <span className="threshold-input">
              <input
                type="number"
                min="0.1"
                max="100"
                step="0.1"
                value={thresholdMp}
                onChange={(event) => setThresholdMp(event.target.value)}
                aria-label="Minimum image resolution in megapixels"
              />
              <span>MP</span>
              <ChevronDown size={14} aria-hidden="true" />
            </span>
            <span className="threshold-hint">
              Strictly greater than threshold
            </span>
          </label>
          <label className="source-field">
            <span className="field-label">IMAGE SOURCE</span>
            <select
              value={source}
              onChange={(event) =>
                setSource(event.target.value as SearchResponse["provider"])
              }
              aria-label="Image source"
            >
              <option value="commons">Wikimedia Commons</option>
              <option value="google-places">Google Places Photos</option>
              <option value="mapillary">Mapillary Street Photos</option>
              <option value="kartaview">KartaView Street Photos</option>
            </select>
            <span className="threshold-hint">
              {source === "google-places"
                ? "Requires GOOGLE_MAPS_API_KEY"
                : source === "mapillary"
                  ? "Requires MAPILLARY_ACCESS_TOKEN"
                  : source === "kartaview"
                    ? "Public street imagery · no key required"
                    : "Dated, open-license files"}
            </span>
          </label>
        </form>
        {error && (
          <p className="error-message" role="alert">
            <X size={15} />
            {error}
          </p>
        )}
      </section>

      <section className="results-section" aria-live="polite">
        <div className="results-heading">
          <div>
            <p className="eyebrow">
              <span>02</span> THE COLLECTION
            </p>
            <h2 ref={resultsHeadingRef} tabIndex={-1}>
              {data ? data.query : "A place takes shape."}
            </h2>
          </div>
          {data && (
            <div className="result-count">
              <strong>{data.results.length.toString().padStart(2, "0")}</strong>
              <span>
                {data.provider === "commons" ? "DATED FRAMES" : "PLACE PHOTOS"}
                <br />
                {data.provider === "commons"
                  ? "IN THIS SEARCH"
                  : data.provider === "google-places"
                    ? "FROM GOOGLE PLACES"
                    : `FROM ${providerNames[data.provider].toUpperCase()}`}
              </span>
            </div>
          )}
        </div>

        {!data && !loading && (
          <div className="empty-state">
            <div className="empty-image">
              <ImageIcon size={25} strokeWidth={1.2} />
            </div>
            <p>Begin with a place.</p>
            <span>
              Search a location to gather{" "}
              {source === "google-places"
                ? "Google place photos"
                : source !== "commons"
                  ? `nearby ${providerNames[source]} street photos`
                  : "its Commons collection"}
              .
            </span>
          </div>
        )}
        {loading && (
          <div className="loading-state">
            <LoaderCircle size={23} className="spin" />
            <span>Gathering the collection…</span>
          </div>
        )}

        {data && (
          <>
            <div className="collection-toolbar">
              <div className="sort-label">
                <ArrowDown size={14} />
                <span>
                  {data.provider === "commons"
                    ? "NEWEST COMMONS UPLOAD FIRST"
                    : data.provider === "google-places"
                      ? "GOOGLE RELEVANCE ORDER · DATES UNAVAILABLE"
                      : `NEWEST ${providerNames[data.provider].toUpperCase()} CAPTURE FIRST`}
                </span>
                <span className="toolbar-separator">/</span>
                <span>{data.fetchedCount} FILES REVIEWED</span>
              </div>
              <button
                className="select-page"
                type="button"
                onClick={toggleVisible}
                role="checkbox"
                aria-checked={
                  allVisibleSelected
                    ? true
                    : someVisibleSelected
                      ? "mixed"
                      : false
                }
                disabled={!visible.some((image) => image.downloadable)}
              >
                <span
                  className={`select-box ${allVisibleSelected ? "checked" : ""}`}
                >
                  {allVisibleSelected && <Check size={12} />}
                </span>
                {allVisibleSelected ? "DESELECT PAGE" : "SELECT PAGE"}
              </button>
            </div>

            {data.results.length === 0 ? (
              <div className="empty-state compact">
                <p>
                  No{" "}
                  {data.provider === "commons"
                    ? "dated images"
                    : data.provider === "google-places"
                      ? "Google place photos"
                      : `nearby ${providerNames[data.provider]} photos`}{" "}
                  above {formatPixels(data.minPixels)}.
                </p>
                <span>
                  Try a broader location or lower the resolution threshold.
                </span>
              </div>
            ) : (
              <div className="image-grid">
                {visible.map((image, index) => (
                  <article
                    className={`image-card ${selected.has(image.id) ? "is-selected" : ""}`}
                    key={image.id}
                    style={{ "--card-index": index } as React.CSSProperties}
                  >
                    <div className="image-frame">
                      <button
                        className="image-open"
                        type="button"
                        onClick={() => setLightbox(image)}
                        aria-label={`Preview ${image.title}`}
                      >
                        <Image
                          src={image.thumbnailUrl}
                          alt={image.title
                            .replace(/^File:/, "")
                            .replaceAll("_", " ")}
                          fill
                          sizes="(max-width: 620px) 100vw, (max-width: 1000px) 50vw, 33vw"
                          unoptimized
                        />
                      </button>
                      <button
                        className={`card-select ${selected.has(image.id) ? "checked" : ""}`}
                        type="button"
                        onClick={() => toggleSelected(image.id)}
                        role="checkbox"
                        aria-checked={selected.has(image.id)}
                        disabled={
                          !image.downloadable ||
                          (!selected.has(image.id) && selected.size >= 10)
                        }
                        aria-label={`${selected.has(image.id) ? "Deselect" : "Select"} ${image.title}`}
                        title={
                          image.downloadable
                            ? "Select for download"
                            : "Batch download is not enabled for this image"
                        }
                      >
                        {selected.has(image.id) ? (
                          <Check size={15} />
                        ) : (
                          <span />
                        )}
                      </button>
                      <span className="image-number">
                        {String(page * pageSize + index + 1).padStart(2, "0")}
                      </span>
                      {!image.downloadable && (
                        <span className="license-flag">VIEW ONLY</span>
                      )}
                      <button
                        className="expand-image"
                        type="button"
                        onClick={() => setLightbox(image)}
                        aria-label="Expand image"
                      >
                        <ArrowUpRight size={17} />
                      </button>
                    </div>
                    <div className="card-details">
                      <div className="card-title-row">
                        <h3 title={image.title}>
                          {image.title
                            .replace(/^File:/, "")
                            .replaceAll("_", " ")}
                        </h3>
                        <a
                          href={image.pageUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Open source page"
                        >
                          <ExternalLink size={14} />
                        </a>
                      </div>
                      <div className="card-metadata">
                        <span>
                          {image.width.toLocaleString()} ×{" "}
                          {image.height.toLocaleString()}
                        </span>
                        <span>{formatPixels(image.pixels)}</span>
                      </div>
                      <div className="card-footer">
                        <span className="upload-date">
                          <span className="date-marker" />
                          {image.capturedDate
                            ? `${image.capturedDate} · CAPTURE DAY`
                            : image.uploadedAt
                              ? `${formatDate(image.uploadedAt)} UTC`
                              : "DATE UNAVAILABLE"}
                        </span>
                        <span
                          className="license-name"
                          title={
                            image.license ?? "License metadata unavailable"
                          }
                        >
                          {image.licenseUrl ? (
                            <a
                              href={image.licenseUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {image.license ?? "License"}
                            </a>
                          ) : (
                            (image.license ?? "License not listed")
                          )}
                        </span>
                      </div>
                      <div className="card-source">
                        <span>
                          {data.provider === "commons"
                            ? "WIKIMEDIA COMMONS · UPLOAD DATE"
                            : data.provider === "google-places"
                              ? "GOOGLE PLACES · RELEVANCE"
                              : `${providerNames[data.provider].toUpperCase()} · CAPTURE DATE`}
                        </span>
                        <span>
                          {image.downloadable ? "DOWNLOADABLE" : "VIEW ONLY"}
                        </span>
                      </div>
                      {image.artist && (
                        <div className="card-attribution">
                          Photo: {image.artist}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}

            <div className="collection-footer">
              <div className="result-notes">
                <span>{data.undatedCount} without date</span>
                <span>{data.belowThresholdCount} below threshold</span>
                <span>{data.missingDimensionsCount} without dimensions</span>
                <span>{data.downloadRestrictedCount} view only</span>
              </div>
              <div className="pagination">
                <label className="page-size-control">
                  <span>SHOW</span>
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPage(0);
                    }}
                    aria-label="Results per page"
                  >
                    {PAGE_SIZE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="page-indicator">
                  {String(page + 1).padStart(2, "0")} <span>/</span>{" "}
                  {String(Math.max(1, pageCount)).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(0, current - 1))}
                  disabled={page === 0}
                  aria-label="Previous page"
                >
                  <ArrowLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage((current) => Math.min(pageCount - 1, current + 1))
                  }
                  disabled={page >= pageCount - 1}
                  aria-label="Next page"
                >
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
            {(data.capped ||
              data.provider === "kartaview" ||
              data.provider === "mapillary") && (
              <p className="coverage-note">
                {data.provider === "commons"
                  ? "Showing the first 200 matching files. Results are newest-first within this bounded Commons search, not across all images online."
                  : data.provider === "google-places"
                    ? "Showing the available Google Places photos for the matched place. Google does not provide verified upload dates."
                    : `Showing a bounded nearby ${providerNames[data.provider]} collection. Coverage varies; capture dates do not prove an exact place depiction.${data.provider === "kartaview" ? " KartaView times have no documented timezone; only capture days are shown. Location lookup: © OpenStreetMap contributors." : ""}`}
              </p>
            )}
          </>
        )}
      </section>

      {data && (
        <aside
          className={`selection-bar ${selectedCount ? "visible" : ""}`}
          aria-live="polite"
        >
          <div>
            <span className="selection-indicator">
              <Check size={13} />
            </span>
            <strong>{selectedCount}</strong>
            <span>SELECTED</span>
            <span className="selection-limit">UP TO 10 FILES</span>
          </div>
          <button
            type="button"
            onClick={downloadSelected}
            disabled={
              data.provider !== "commons" ||
              !selectedCount ||
              downloading ||
              !data.results.some(
                (image) => selected.has(image.id) && image.downloadable,
              )
            }
          >
            {downloading ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Download size={16} />
            )}
            <span>
              {data.provider !== "commons"
                ? `${providerNames[data.provider].toUpperCase()} PHOTOS ARE VIEW-ONLY`
                : downloading
                  ? "PREPARING ARCHIVE"
                  : "DOWNLOAD ZIP"}
            </span>
          </button>
          <button
            className="clear-selection"
            type="button"
            onClick={() => setSelected(new Set())}
            aria-label="Clear selection"
          >
            <X size={17} />
          </button>
        </aside>
      )}

      <footer className="site-footer">
        <span>
          FIELDNOTES <span className="footer-slash">/</span> IMAGE RESEARCH
        </span>
        <span>
          {data?.provider === "google-places"
            ? "PHOTOS VIA GOOGLE PLACES · REQUIRED ATTRIBUTION SHOWN"
            : data && data.provider !== "commons"
              ? `PHOTOS VIA ${providerNames[data.provider].toUpperCase()} · VIEW ONLY`
              : "IMAGES VIA WIKIMEDIA COMMONS · EACH FILE RETAINS ITS SOURCE ATTRIBUTION"}
        </span>
        <a
          href={
            data?.provider === "google-places"
              ? "https://www.google.com/maps"
              : data?.provider === "mapillary"
                ? "https://www.mapillary.com/"
                : data?.provider === "kartaview"
                  ? "https://kartaview.org/"
                  : "https://commons.wikimedia.org/"
          }
          target="_blank"
          rel="noreferrer"
        >
          VISIT THE COLLECTION <ArrowUpRight size={13} />
        </a>
      </footer>

      {lightbox && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setLightbox(null)}
            aria-label="Close preview"
          >
            <X size={21} />
          </button>
          <div
            className="lightbox-image"
            onClick={(event) => event.stopPropagation()}
          >
            <Image
              src={lightbox.thumbnailUrl}
              alt={lightbox.title.replace(/^File:/, "").replaceAll("_", " ")}
              fill
              sizes="90vw"
              unoptimized
            />
          </div>
          <div className="lightbox-caption">
            <div>
              <span>
                {lightbox.title.replace(/^File:/, "").replaceAll("_", " ")}
              </span>
              <small>
                {lightbox.width.toLocaleString()} ×{" "}
                {lightbox.height.toLocaleString()} ·{" "}
                {lightbox.capturedDate
                  ? `${lightbox.capturedDate} · CAPTURE DAY · `
                  : lightbox.uploadedAt
                    ? `${formatDate(lightbox.uploadedAt)} · `
                    : "DATE UNAVAILABLE · "}
                {lightbox.license ?? "License unlisted"}
                {lightbox.artist ? ` · Photo: ${lightbox.artist}` : ""}
              </small>
            </div>
            <a href={lightbox.pageUrl} target="_blank" rel="noreferrer">
              SOURCE PAGE <ExternalLink size={14} />
            </a>
          </div>
        </div>
      )}
    </main>
  );
}
