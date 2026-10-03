import { ZipArchive } from "archiver";
import { PassThrough, Readable } from "node:stream";
import { NextResponse } from "next/server";
import { downloadRequestSchema } from "../../../lib/contracts";
import { fetchDownloadableOriginal } from "../../../server/commons";
import { getSnapshot } from "../../../server/snapshots";
import { parseServerConfig } from "../../../server/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeFilename(title: string): string {
  const basename = title
    .replace(/^File:/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .trim();
  return basename.slice(0, 180) || "image";
}

export async function POST(request: Request) {
  try {
    parseServerConfig();
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Invalid server configuration.",
      },
      { status: 503 },
    );
  }
  const sessionId =
    request.headers.get("x-fieldnotes-session") ??
    request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)fieldnotes_session=([^;]+)/)?.[1];
  if (!sessionId) {
    return NextResponse.json(
      { error: "Search session expired." },
      { status: 401 },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Send a valid JSON download request." },
      { status: 400 },
    );
  }

  const parsed = downloadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Select between 1 and 10 eligible images." },
      { status: 400 },
    );
  }

  const snapshot = getSnapshot(parsed.data.snapshotId, sessionId);
  if (!snapshot) {
    return NextResponse.json(
      { error: "Search snapshot expired or unavailable." },
      { status: 404 },
    );
  }
  const selectedImages = parsed.data.imageIds
    .map((id) => snapshot.results.find((image) => image.id === id))
    .filter((image): image is NonNullable<typeof image> => Boolean(image));
  if (selectedImages.length !== new Set(parsed.data.imageIds).size) {
    return NextResponse.json(
      { error: "One or more selected images are not in this snapshot." },
      { status: 400 },
    );
  }
  if (selectedImages.some((image) => !image.downloadable)) {
    return NextResponse.json(
      { error: "One or more selected images are not eligible for download." },
      { status: 403 },
    );
  }
  const uniqueImages = [
    ...new Map(selectedImages.map((image) => [image.id, image])).values(),
  ];
  try {
    const archiveStream = new PassThrough();
    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.on("warning", (error: Error) => archiveStream.destroy(error));
    archive.on("error", (error: Error) => archiveStream.destroy(error));
    archive.pipe(archiveStream);

    const manifest: Array<{
      id: string;
      title: string;
      sourcePage: string;
      license: string | null;
      licenseUrl: string | null;
      attribution: string | null;
      uploadedAt: string;
      dimensions: string;
      result: string;
    }> = [];
    for (const selectedImage of uniqueImages) {
      const title = selectedImage.title;
      try {
        const { buffer, image } = await fetchDownloadableOriginal(
          title,
          snapshot.minPixels,
        );
        archive.append(buffer, { name: safeFilename(title) });
        manifest.push({
          id: selectedImage.id,
          title,
          sourcePage: image.pageUrl,
          license: image.license,
          licenseUrl: image.licenseUrl,
          attribution: image.artist,
          uploadedAt: image.uploadedAt ?? "",
          dimensions: `${image.width}x${image.height}`,
          result: "included",
        });
      } catch (error) {
        manifest.push({
          id: selectedImage.id,
          title,
          sourcePage: selectedImage.pageUrl,
          license: null,
          licenseUrl: selectedImage.licenseUrl,
          attribution: null,
          uploadedAt: "",
          dimensions: "",
          result: error instanceof Error ? error.message : "Download failed",
        });
      }
    }

    const includedCount = manifest.filter(
      (item) => item.result === "included",
    ).length;
    if (includedCount === 0) {
      await archive.abort();
      return NextResponse.json(
        {
          error:
            "None of the selected files could be downloaded. Check their licenses and try again.",
        },
        { status: 422 },
      );
    }
    archive.append(
      JSON.stringify(
        {
          source: "Wikimedia Commons",
          createdAt: new Date().toISOString(),
          files: manifest,
        },
        null,
        2,
      ),
      { name: "manifest.json" },
    );
    void archive.finalize();

    return new Response(Readable.toWeb(archiveStream) as ReadableStream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="location-images.zip"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create the archive.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
