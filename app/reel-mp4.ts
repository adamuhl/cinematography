import { Conversion, HLS_FORMATS, Input, Mp4OutputFormat, Output, StreamTarget, UrlSource } from "mediabunny";
import type { StreamTargetChunk } from "mediabunny";

// Repackage the existing Mux VOD without a second upload or a permanent public MP4.
// A normal (non-fragmented) MP4 needs a small header rewrite at the end.
export async function prepareMp4(
  playbackId: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
  handle?: FileSystemFileHandle,
) {
  signal.throwIfAborted();
  const input = new Input({
    formats: HLS_FORMATS,
    source: new UrlSource(`https://stream.mux.com/${encodeURIComponent(playbackId)}.m3u8?max_resolution=1080p&rendition_order=desc`, {
      requestInit: { credentials: "omit", referrerPolicy: "no-referrer" },
      getRetryDelay: (attempt) => attempt < 3 ? 0.5 * 2 ** attempt : null,
    }),
  });
  let file: FileSystemWritableFileStream | undefined;
  let blob = new Blob([], { type: "video/mp4" });
  let conversion: Conversion | undefined;
  const stop = () => {
    if (conversion?.state === "executing") void conversion.cancel().catch(() => {});
    input.dispose();
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({
      async write(chunk) {
        signal.throwIfAborted();
        if (file) return file.write(chunk);
        const { position, data } = chunk;
        const prefix = position > blob.size
          ? [blob, new Uint8Array(position - blob.size)]
          : [blob.slice(0, position)];
        blob = new Blob([...prefix, data, blob.slice(position + data.byteLength)], { type: "video/mp4" });
      },
    }), { chunked: true, chunkSize: 4 * 1024 * 1024 });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    conversion = await Conversion.init({ input, output, tracks: "primary" });
    if (!conversion.isValid || !conversion.utilizedTracks.some((track) => track.isVideoTrack())
      || (!conversion.utilizedTracks.some((track) => track.isAudioTrack()) && await input.getPrimaryAudioTrack())) {
      throw new Error("Unavailable tracks");
    }
    signal.throwIfAborted();
    if (handle) file = await handle.createWritable();
    signal.throwIfAborted();
    conversion.onProgress = (fraction) => progress(Math.min(99, Math.floor(100 * fraction)));
    await conversion.execute();
    signal.throwIfAborted();
    if (file) {
      await file.close();
      return;
    }
    if (!blob.size) throw new Error("Empty video");
    return blob;
  } catch (error) {
    await file?.abort().catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    input.dispose();
  }
}
