import type { Project } from "./project-data";

export function allowsReelDownload(
  reel: { makeVideosDownloadable?: boolean; projects: Project[] },
  playbackId: string,
) {
  return reel.makeVideosDownloadable === true && /^[a-zA-Z0-9]+$/.test(playbackId)
    && reel.projects.some((project) => (project.videos ?? (project.video ? [project.video] : []))
      .some((video) => video.status === "ready" && video.playbackId === playbackId));
}

export function downloadFilename(project: string, spot: string | undefined, number: number, total: number) {
  const clean = (text: string) => Array.from(text, (char) => char.charCodeAt(0) < 32 ? " " : char)
    .join("").replace(/[<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim();
  const title = clean(project);
  const label = spot && clean(spot);
  const name = [title, total > 1 ? String(number).padStart(2, "0") : "", label !== title ? label : ""]
    .filter(Boolean).join(" - ");
  return (Array.from(name).slice(0, 110).join("").replace(/^[. ]+|[. ]+$/g, "") || "Reel") + ".mp4";
}
