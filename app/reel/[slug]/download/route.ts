import { cookies } from "next/headers";
import { getPrivateReel } from "../../../../sanity/lib/projects";
import { reelCookieName, verifyReelSession } from "../../../reel-auth";
import { allowsReelDownload } from "../../../reel-download";

// Keep this under /reel/[slug] so the browser sends the path-scoped unlock cookie.
// Recheck the published reel at click time, including on already-open pages.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const playbackId = new URL(request.url).searchParams.get("video") ?? "";
  const reel = await getPrivateReel(slug);
  const respond = (status: number) => new Response(null, {
    status, headers: { "Cache-Control": "private, no-store" },
  });

  if (!reel || !reel.makeVideosDownloadable) return respond(404);
  if (reel.passwordHash && !verifyReelSession(slug, (await cookies()).get(reelCookieName(slug))?.value)) {
    return respond(401);
  }
  return respond(allowsReelDownload(reel, playbackId) ? 204 : 404);
}
