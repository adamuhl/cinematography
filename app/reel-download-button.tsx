"use client";

import { useEffect, useRef, useState } from "react";

type DownloadProps = { slug: string; playbackId: string; filename: string };
type SaveWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};

export function ReelDownload({ slug, playbackId, filename }: DownloadProps) {
  const task = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [saveUrl, setSaveUrl] = useState("");
  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => {
    if (!saveUrl) return;
    const timer = setTimeout(() => setSaveUrl(""), 120_000);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(saveUrl);
    };
  }, [saveUrl]);

  async function download() {
    if (task.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    task.current = controller;
    setMessage("");
    setProgress(0);
    try {
      // The system file picker must open within the original click gesture.
      const handle = await (window as SaveWindow).showSaveFilePicker?.({
        suggestedName: filename,
        types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }],
      });
      const permission = await fetch(
        `/reel/${encodeURIComponent(slug)}/download?video=${encodeURIComponent(playbackId)}`,
        { method: "POST", cache: "no-store", signal },
      );
      if (permission.status === 401) {
        setMessage("Reload the reel and enter the password again.");
        return;
      }
      if (permission.status === 404) {
        setMessage("This download is no longer available. Reload the reel.");
        return;
      }
      if (permission.status !== 204) throw new Error("Could not confirm download");
      const { prepareMp4 } = await import("./reel-mp4");
      const blob = await prepareMp4(playbackId, signal, setProgress, handle);
      signal.throwIfAborted();
      if (blob) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        setSaveUrl(link.href);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setMessage("If the download didn’t start, use Save MP4.");
      } else {
        setMessage("MP4 saved.");
      }
    } catch (error) {
      if (!signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setMessage("Couldn’t save the video. Check your connection and available space, then try again.");
      }
    } finally {
      task.current = null;
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="reel-download">
      {saveUrl ? (
        <a href={saveUrl} download={filename} aria-label={`Save ${filename}`}>Save MP4</a>
      ) : (
        <button type="button" onClick={busy ? () => task.current?.abort() : download}
          aria-label={`${busy ? "Cancel download of" : "Download"} ${filename}`}>
          {busy ? "Cancel" : (
            <>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 1v9m-4-4 4 4 4-4M2 11v3h12v-3" />
              </svg>
              Download MP4
            </>
          )}
        </button>
      )}
      <span role="status">{busy ? (progress ? `Preparing MP4 · ${progress}%` : "Preparing MP4…") : message}</span>
    </div>
  );
}
