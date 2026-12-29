// v0.8 separates a small site shell from chapter-loaded production artwork.
// The old 2 MB whole-campaign gate prevented additional animation frames.
// Each download figure is gzip bytes and includes the offline worker.
export const PRESENTATION_BUDGET=Object.freeze({
  initialGzipBytes:2_000_000,
  // The shell plus Chapter I for the 3D view. 0.37 raised it from 8 MB, as Chapter I's
  // figures wear generated bodies; the asset foundation (0.39) raised it from 10 MB
  // for the world models to come, as 3D players no longer download the 2D art; the
  // worlds and gameplay plan raised it from 12 MB for regional ground, trees and landmarks.
  // The owner raised it from 16 MB on 4 November 2026, when #74's restored faces left 32 KB.
  chapterOneGzipBytes:18_000_000,
  chapterOneLightGzipBytes:14_750_000,
  // The shell plus any one chapter with its 2D art: a device's first visit there.
  // 26 MB accommodated the five restored face atlases and seam-safe distant
  // heads (+1.8 MB across the full asset inventory); the owner raised it to
  // 28 MB on 4 November 2026 for room to grow. Startup stays unchanged.
  chapterGroupGzipBytes:28_000_000,
  // Raised from 24 MB with the asset foundation (0.39), then from 50 MB by the
  // worlds and gameplay plan; shared kits and textures count once.
  completeGzipBytes:80_000_000,
  decodedEntries:40,
  decodedBytes:64*1024*1024
});
