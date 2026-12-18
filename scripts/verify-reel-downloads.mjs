import assert from "node:assert/strict";
import { allowsReelDownload, downloadFilename } from "../app/reel-download.ts";

const clip = { playbackId: "abc123", status: "ready" };
const projects = [
  { video: clip },
  { videos: [{ ...clip, playbackId: "other" }, { ...clip, playbackId: "third" }] },
  { videos: [{ playbackId: "processing", status: "preparing" }] },
];
const enabled = { projects, makeVideosDownloadable: true };

for (const flag of [undefined, false, "true", 1]) {
  assert.equal(allowsReelDownload({ projects, makeVideosDownloadable: flag }, clip.playbackId), false);
}
for (const valid of ["abc123", "other", "third"]) assert.equal(allowsReelDownload(enabled, valid), true);
for (const invalid of ["", "processing", "unrelated", "ABC123", "abc123/other"]) {
  assert.equal(allowsReelDownload(enabled, invalid), false);
}
assert.equal(allowsReelDownload({ projects: [], makeVideosDownloadable: true }, "abc123"), false);
assert.equal(downloadFilename("Project", undefined, 1, 1), "Project.mp4");
assert.equal(downloadFilename("Project", "Night / day", 2, 2), "Project - 02 - Night day.mp4");
assert.equal(downloadFilename("Project", undefined, 2, 2), "Project - 02.mp4");
assert.equal(downloadFilename("../", undefined, 1, 1), "Reel.mp4");
console.log("Reel download opt-in, clip membership and filenames verified.");
