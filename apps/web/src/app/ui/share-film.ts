import { CARD_WIDTH, cardHeight, type CardShape, FILM_FPS, FILM_SECONDS, fullCanvas } from './share-card';

/** Why a film cannot be made here: WebCodecs needs HTTPS, and some browsers have no H.264 encoder. */
export type NoFilm = 'https' | 'encoder';

/** Whether this browser can encode a card of both shapes as H.264; the reason when it cannot. */
export async function filmBlocker(): Promise<NoFilm | null> {
  if (typeof window === 'undefined' || !window.isSecureContext) return 'https';
  if (typeof VideoEncoder === 'undefined') return 'encoder';
  try {
    const { supported } = await VideoEncoder.isConfigSupported({
      codec: 'avc1.640032',
      width: CARD_WIDTH,
      height: cardHeight('story'),
      bitrate: 3_000_000,
      framerate: FILM_FPS,
    });
    return supported ? null : 'encoder';
  } catch {
    return 'encoder';
  }
}

/**
 * The card as a silent H.264 MP4 film of its full size. `draw` paints the frame at second `t`. Stops with
 * an `AbortError` when `signal` aborts.
 */
export async function cardFilm(
  name: string,
  draw: (canvas: HTMLCanvasElement, t: number) => void,
  shape: CardShape,
  signal: AbortSignal,
): Promise<File> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_MEDIUM } = await import('mediabunny');
  signal.throwIfAborted();
  const canvas = fullCanvas(shape);
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_MEDIUM });
  output.addVideoTrack(source, { frameRate: FILM_FPS });
  try {
    await output.start();
    const frames = Math.round(FILM_SECONDS * FILM_FPS);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      draw(canvas, i / FILM_FPS);
      await source.add(i / FILM_FPS, 1 / FILM_FPS);
    }
    signal.throwIfAborted();
    await output.finalize();
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => undefined);
    throw e;
  }
  return new File([output.target.buffer!], `${name}.mp4`, { type: 'video/mp4' });
}
