export const RENDER_FPS = 30;
export const RENDER_CHUNK_FRAMES = 240;
export const RENDER_CHUNK_CONCURRENCY = 2;
export const MAX_RENDER_CHUNKS = 12;
const MAX_RENDER_FRAMES = 90 * RENDER_FPS;

export type RenderFrameRange = [number, number];

export function createRenderFrameRanges(
  totalFrames: number,
  framesPerChunk = RENDER_CHUNK_FRAMES,
): RenderFrameRange[] {
  if (!Number.isSafeInteger(totalFrames) || totalFrames < 1) {
    throw new Error('The render duration must contain at least one frame.');
  }
  if (totalFrames > MAX_RENDER_FRAMES) {
    throw new Error('The Reel cannot be longer than 90 seconds.');
  }
  if (!Number.isSafeInteger(framesPerChunk) || framesPerChunk < 1) {
    throw new Error('The render chunk size must contain at least one frame.');
  }

  const chunkCount = Math.ceil(totalFrames / framesPerChunk);
  if (chunkCount > MAX_RENDER_CHUNKS) {
    throw new Error('The Reel is too long to render within the configured chunk limit.');
  }

  return Array.from({ length: chunkCount }, (_, index) => {
    const startFrame = index * framesPerChunk;
    return [startFrame, Math.min(startFrame + framesPerChunk - 1, totalFrames - 1)];
  });
}

export function getRenderChunkArtifactNames(index: number) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= MAX_RENDER_CHUNKS) {
    throw new Error('Invalid render chunk index.');
  }

  const suffix = String(index).padStart(3, '0');
  return {
    video: `render-video-${suffix}.ts` as const,
    audio: `render-audio-${suffix}.aac` as const,
  };
}
