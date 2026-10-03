import { NextResponse } from "next/server";
import { searchRequestSchema } from "../../../lib/contracts";
import { searchCommons } from "../../../server/commons";
import { searchGooglePlaces } from "../../../server/google-places";
import { searchMapillary } from "../../../server/mapillary";
import { searchKartaView } from "../../../server/kartaview";
import { parseServerConfig } from "../../../server/config";
import { createSessionId, createSnapshot } from "../../../server/snapshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
      ?.match(/(?:^|;\s*)fieldnotes_session=([^;]+)/)?.[1] ??
    createSessionId();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Send a valid JSON search request." },
      { status: 400 },
    );
  }

  const parsed = searchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a location and a valid pixel threshold." },
      { status: 400 },
    );
  }

  try {
    const results =
      parsed.data.source === "google-places"
        ? await searchGooglePlaces(parsed.data.location, parsed.data.minPixels)
        : parsed.data.source === "mapillary"
          ? await searchMapillary(parsed.data.location, parsed.data.minPixels)
          : parsed.data.source === "kartaview"
            ? await searchKartaView(parsed.data.location, parsed.data.minPixels)
            : await searchCommons(parsed.data.location, parsed.data.minPixels);
    const snapshot = createSnapshot(sessionId, results);
    const response = NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
    response.headers.set(
      "Set-Cookie",
      `fieldnotes_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`,
    );
    return response;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Image search failed. Please try again.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
