// PNG in and out, pure JavaScript (pngjs, no native module, so the server bundles into one file).
// Every pixel operation of the images tools works on an RGBA buffer, 4 bytes per pixel.
import { PNG } from "pngjs";

export type Rgba = { width: number; height: number; data: Buffer };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte);
}

/** Decodes a PNG into RGBA (palette, grey and 16-bit PNGs are expanded). Throws on anything else. */
export function decodePng(bytes: Buffer, label = "image"): Rgba {
  if (!isPng(bytes)) throw new Error(`${label} is not a PNG file.`);
  const png = PNG.sync.read(bytes);
  return { width: png.width, height: png.height, data: png.data };
}

export function encodePng(image: Rgba): Buffer {
  const png = new PNG({ width: image.width, height: image.height });
  image.data.copy(png.data);
  return PNG.sync.write(png, { colorType: 6 });
}

/** An empty (fully transparent) image. */
export function blank(width: number, height: number): Rgba {
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

/**
 * A smaller copy, `width` pixels wide (aspect kept), averaging each source box with alpha
 * weighting so transparent pixels do not darken the edges. Never enlarges.
 */
export function downscale(image: Rgba, width: number): Rgba {
  if (width >= image.width) return image;
  const scale = image.width / width;
  const height = Math.max(1, Math.round(image.height / scale));
  const out = blank(width, height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * scale);
    const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * scale);
      const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((x + 1) * scale)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * image.width + sx) * 4;
          const alpha = image.data[i + 3];
          r += image.data[i] * alpha;
          g += image.data[i + 1] * alpha;
          b += image.data[i + 2] * alpha;
          a += alpha;
          count++;
        }
      }
      const o = (y * width + x) * 4;
      if (a > 0) {
        out.data[o] = Math.round(r / a);
        out.data[o + 1] = Math.round(g / a);
        out.data[o + 2] = Math.round(b / a);
      }
      out.data[o + 3] = Math.round(a / count);
    }
  }
  return out;
}
