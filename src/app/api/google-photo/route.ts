import { NextResponse } from "next/server";
import { fetchGooglePhoto } from "../../../server/google-places";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim();
  const photoIndex = Number(url.searchParams.get("i"));
  if (!query || query.length > 300 || !Number.isInteger(photoIndex)) {
    return NextResponse.json(
      { error: "Invalid Google photo request." },
      { status: 400 },
    );
  }
  try {
    const response = await fetchGooglePhoto(query, photoIndex);
    return new Response(response.body, {
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "image/jpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Google photo request failed.",
      },
      { status: 502 },
    );
  }
}
