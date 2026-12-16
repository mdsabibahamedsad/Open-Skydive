import { desktopCapturer, screen } from 'electron';
import type { DisplayInfo, ScreenCapture, CapturedImage } from './vision/frameStream';

/**
 * Electron screen capture for continuous frame streaming.
 * Frames stay in memory: a NativeImage for encoding and a raw BGRA copy for
 * change detection. Nothing is written to disk here.
 */
export class ElectronScreenCapture implements ScreenCapture {
  getDisplay(): DisplayInfo {
    const display = screen.getPrimaryDisplay();
    const b = display.bounds;
    return {
      bounds: { x: b.x, y: b.y, width: b.width, height: b.height },
      scaleFactor: display.scaleFactor || 1,
    };
  }

  cursorPoint(): { x: number; y: number } {
    const p = screen.getCursorScreenPoint();
    return { x: p.x, y: p.y };
  }

  async capture(opts: { scale: number; maxWidth: number }): Promise<CapturedImage> {
    const display = screen.getPrimaryDisplay();
    const dw = display.bounds.width;
    const dh = display.bounds.height;
    let targetW = Math.max(64, Math.round(dw * opts.scale));
    let targetH = Math.max(64, Math.round(dh * opts.scale));
    const cap = Math.min(1, opts.maxWidth / targetW);
    if (cap < 1) {
      targetW = Math.round(targetW * cap);
      targetH = Math.round(targetH * cap);
    }
    targetW = Math.max(64, targetW);
    targetH = Math.max(64, targetH);

    // thumbnailSize is in DIP on most platforms. Multiplying by the scale
    // factor gives sharp frames on high-DPI displays, and the cap keeps the
    // maximum width at maxWidth device pixels.
    const pixelCap = opts.maxWidth;
    const dpr = display.scaleFactor || 1;
    const width = Math.max(64, Math.min(pixelCap, Math.round(targetW * dpr)));
    const height = Math.max(36, Math.round((width * targetH) / targetW));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
      fetchWindowIcons: false,
    });
    const source =
      sources.find((s) => String(s.display_id) === String(display.id)) ||
      sources.find((s) => /screen/i.test(s.name)) ||
      sources[0];
    if (!source || !source.thumbnail || source.thumbnail.isEmpty()) {
      throw new Error(
        'No screen frame available. On macOS, allow Screen Recording for Open Skydive. On Linux Wayland, accept the screen sharing dialog.'
      );
    }

    const thumbnail = source.thumbnail;
    const size = thumbnail.getSize();
    const bgra = new Uint8Array(thumbnail.toBitmap());

    return {
      width: size.width,
      height: size.height,
      bgra,
      encodeJpeg: (quality: number) => {
        const finalSize = thumbnail.getSize();
        const jpeg = thumbnail.toJPEG(Math.round(quality));
        return {
          dataUrl: 'data:image/jpeg;base64,' + jpeg.toString('base64'),
          width: finalSize.width,
          height: finalSize.height,
        };
      },
    };
  }
}
