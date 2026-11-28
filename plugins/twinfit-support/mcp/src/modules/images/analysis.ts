// Pixel checks of exercise frames (images skill, section 5): transparent background, floor
// shadows, and static parts that jump against the Start. Pure functions on RGBA buffers.
import { blank, type Rgba } from "./png.ts";

/** Alpha at or above this counts as the drawing (masks for the static region). */
const MASK_ALPHA = 128;
/** Alpha at or above this is a solid pixel (edges of the drawing are softer). */
const SOLID_ALPHA = 230;
/** Alpha at or below this is background. */
const CLEAR_ALPHA = 8;

const alphaAt = (image: Rgba, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3];

// --- transparency --------------------------------------------------------------------------------

export type TransparencyReport = {
  /** Mean alpha of an 8×8 patch in each corner: top-left, top-right, bottom-left, bottom-right. */
  corners_alpha: [number, number, number, number];
  /** Share of the 2 % border that is not background (alpha > 8). */
  border_non_transparent: number;
  /** Share of all pixels that are background. */
  transparent_share: number;
  /** Every corner is background: the style's transparent background is there. */
  background_transparent: boolean;
};

export function transparency(image: Rgba): TransparencyReport {
  const patch = Math.max(1, Math.min(8, Math.floor(Math.min(image.width, image.height) / 4)));
  const corner = (cx: number, cy: number) => {
    let sum = 0;
    for (let y = cy; y < cy + patch; y++) for (let x = cx; x < cx + patch; x++) sum += alphaAt(image, x, y);
    return Math.round(sum / (patch * patch));
  };
  const corners: [number, number, number, number] = [
    corner(0, 0),
    corner(image.width - patch, 0),
    corner(0, image.height - patch),
    corner(image.width - patch, image.height - patch),
  ];
  const border = Math.max(1, Math.round(Math.min(image.width, image.height) * 0.02));
  let borderTotal = 0;
  let borderFilled = 0;
  let clear = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const a = alphaAt(image, x, y);
      if (a <= CLEAR_ALPHA) clear++;
      if (x < border || y < border || x >= image.width - border || y >= image.height - border) {
        borderTotal++;
        if (a > CLEAR_ALPHA) borderFilled++;
      }
    }
  }
  return {
    corners_alpha: corners,
    border_non_transparent: round3(borderFilled / borderTotal),
    transparent_share: round3(clear / (image.width * image.height)),
    background_transparent: corners.every((a) => a <= CLEAR_ALPHA),
  };
}

// --- floor shadow --------------------------------------------------------------------------------

export type Box = { x: number; y: number; width: number; height: number };

export type ShadowReport = {
  detected: boolean;
  /** Semi-transparent pixels near the floor that touch no solid pixel. */
  pixels: number;
  box: Box | null;
  mean_alpha: number | null;
};

/** Whether a solid pixel lies within `radius` of (x, y). */
function nearSolid(image: Rgba, x: number, y: number, radius: number): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= image.height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= image.width) continue;
      if (alphaAt(image, xx, yy) >= SOLID_ALPHA) return true;
    }
  }
  return false;
}

/**
 * The floor-shadow pixels: semi-transparent (8 < alpha < 230), in the floor zone (the lowest 12 %
 * of the image height above the lowest non-background row), and not within 2 px of a solid pixel
 * (so the soft edges of the feet and the equipment are kept).
 */
function shadowPixels(image: Rgba): number[] {
  let bottom = -1;
  for (let y = image.height - 1; y >= 0 && bottom < 0; y--) {
    for (let x = 0; x < image.width; x++) {
      if (alphaAt(image, x, y) > CLEAR_ALPHA) {
        bottom = y;
        break;
      }
    }
  }
  if (bottom < 0) return [];
  const top = Math.max(0, bottom - Math.round(image.height * 0.12));
  const found: number[] = [];
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < image.width; x++) {
      const a = alphaAt(image, x, y);
      if (a > CLEAR_ALPHA && a < SOLID_ALPHA && !nearSolid(image, x, y, 2)) found.push(y * image.width + x);
    }
  }
  return found;
}

export function floorShadow(image: Rgba): ShadowReport {
  const found = shadowPixels(image);
  // A few stray pixels are noise; a shadow is a patch.
  const minimum = Math.max(50, Math.round(image.width * image.height * 0.0005));
  if (!found.length) return { detected: false, pixels: 0, box: null, mean_alpha: null };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  let alpha = 0;
  for (const p of found) {
    const x = p % image.width;
    const y = Math.floor(p / image.width);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    alpha += image.data[p * 4 + 3];
  }
  return {
    detected: found.length >= minimum,
    pixels: found.length,
    box: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
    mean_alpha: Math.round(alpha / found.length),
  };
}

/** A copy without the floor shadow (its pixels made fully transparent), and how many were cleared. */
export function removeFloorShadow(image: Rgba): { image: Rgba; cleared: number } {
  const found = shadowPixels(image);
  const data = Buffer.from(image.data);
  for (const p of found) data[p * 4 + 3] = 0;
  return { image: { width: image.width, height: image.height, data }, cleared: found.length };
}

// --- static region shift -------------------------------------------------------------------------

/** The part of the frame that must not move: a band along one side, or a box (fractions of the image). */
export type StaticRegion =
  | { band: "bottom" | "top" | "left" | "right"; size: number }
  | { box: { x: number; y: number; width: number; height: number } };

/** The region in pixels, clamped to the image. */
export function regionBox(region: StaticRegion, width: number, height: number): Box {
  let box: Box;
  if ("band" in region) {
    const w = Math.round(width * region.size);
    const h = Math.round(height * region.size);
    box =
      region.band === "bottom"
        ? { x: 0, y: height - h, width, height: h }
        : region.band === "top"
          ? { x: 0, y: 0, width, height: h }
          : region.band === "left"
            ? { x: 0, y: 0, width: w, height }
            : { x: width - w, y: 0, width: w, height };
  } else {
    box = {
      x: Math.round(region.box.x * width),
      y: Math.round(region.box.y * height),
      width: Math.round(region.box.width * width),
      height: Math.round(region.box.height * height),
    };
  }
  const x = Math.min(Math.max(0, box.x), width - 1);
  const y = Math.min(Math.max(0, box.y), height - 1);
  return {
    x,
    y,
    width: Math.max(1, Math.min(box.width, width - x)),
    height: Math.max(1, Math.min(box.height, height - y)),
  };
}

type Mask = { width: number; height: number; bits: Uint8Array };

function mask(image: Rgba): Mask {
  const bits = new Uint8Array(image.width * image.height);
  for (let i = 0; i < bits.length; i++) bits[i] = image.data[i * 4 + 3] >= MASK_ALPHA ? 1 : 0;
  return { width: image.width, height: image.height, bits };
}

/** A mask `factor` times smaller: a cell is set when at least half of its pixels are. */
function shrink(m: Mask, factor: number): Mask {
  const width = Math.ceil(m.width / factor);
  const height = Math.ceil(m.height / factor);
  const bits = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let set = 0;
      let total = 0;
      for (let sy = y * factor; sy < Math.min(m.height, (y + 1) * factor); sy++) {
        for (let sx = x * factor; sx < Math.min(m.width, (x + 1) * factor); sx++) {
          set += m.bits[sy * m.width + sx];
          total++;
        }
      }
      bits[y * width + x] = set * 2 >= total ? 1 : 0;
    }
  }
  return { width, height, bits };
}

/**
 * Pixels of the region where the Start and the frame shifted by (dx, dy) disagree: the frame's
 * pixel at (x + dx, y + dy) is compared with the Start's at (x, y); outside the frame is empty.
 */
function mismatch(start: Mask, frame: Mask, box: Box, dx: number, dy: number): number {
  let diff = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    const fy = y + dy;
    for (let x = box.x; x < box.x + box.width; x++) {
      const fx = x + dx;
      const f = fx >= 0 && fy >= 0 && fx < frame.width && fy < frame.height ? frame.bits[fy * frame.width + fx] : 0;
      if (f !== start.bits[y * start.width + x]) diff++;
    }
  }
  return diff;
}

export type ShiftReport = {
  /** How far the static region moved in this frame against the Start, in pixels (+x right, +y down). */
  dx: number;
  dy: number;
  /** Disagreeing mask pixels in the region, as a share of the Start's drawn pixels there: as is, and after undoing the shift. */
  mismatch_before: number;
  mismatch_after: number;
  /** The region stays put (within 1 px), or nothing in it to compare. */
  aligned: boolean;
  /** The translate fix that puts the region back on the Start's (-dx, -dy). */
  correction: { dx: number; dy: number };
  region: Box;
  note?: string;
};

/**
 * Finds the shift of the static region of `frame` against `start` (same size): coarse search on
 * masks 4× smaller over ±`maxShift` px, then a ±4 px refinement at full size.
 */
export function staticShift(start: Rgba, frame: Rgba, region: StaticRegion, maxShift = 48): ShiftReport {
  if (start.width !== frame.width || start.height !== frame.height) {
    throw new Error(
      `Frames of different sizes (${start.width}×${start.height} and ${frame.width}×${frame.height}) cannot be compared.`,
    );
  }
  const box = regionBox(region, start.width, start.height);
  const s = mask(start);
  const f = mask(frame);
  let drawn = 0;
  for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) drawn += s.bits[y * s.width + x];
  if (drawn === 0) {
    return {
      dx: 0,
      dy: 0,
      mismatch_before: 0,
      mismatch_after: 0,
      aligned: true,
      correction: { dx: 0, dy: 0 },
      region: box,
      note: "The Start has nothing drawn in this region: nothing to compare.",
    };
  }

  const factor = 4;
  const sc = shrink(s, factor);
  const fc = shrink(f, factor);
  const cbox = regionBox(
    { box: { x: box.x / start.width, y: box.y / start.height, width: box.width / start.width, height: box.height / start.height } },
    sc.width,
    sc.height,
  );
  const range = Math.ceil(maxShift / factor);
  let best = { dx: 0, dy: 0, score: mismatch(sc, fc, cbox, 0, 0) };
  for (let dy = -range; dy <= range; dy++) {
    for (let dx = -range; dx <= range; dx++) {
      const score = mismatch(sc, fc, cbox, dx, dy);
      if (score < best.score || (score === best.score && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))) {
        best = { dx, dy, score };
      }
    }
  }

  const before = mismatch(s, f, box, 0, 0);
  let fine = { dx: 0, dy: 0, score: before };
  const consider = (dx: number, dy: number) => {
    if (Math.abs(dx) > maxShift || Math.abs(dy) > maxShift) return;
    const score = mismatch(s, f, box, dx, dy);
    if (score < fine.score || (score === fine.score && Math.abs(dx) + Math.abs(dy) < Math.abs(fine.dx) + Math.abs(fine.dy))) {
      fine = { dx, dy, score };
    }
  };
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) consider(best.dx * factor + dx, best.dy * factor + dy);

  return {
    dx: fine.dx,
    dy: fine.dy,
    mismatch_before: round3(before / drawn),
    mismatch_after: round3(fine.score / drawn),
    aligned: Math.abs(fine.dx) <= 1 && Math.abs(fine.dy) <= 1,
    correction: { dx: -fine.dx || 0, dy: -fine.dy || 0 },
    region: box,
  };
}

/** A copy moved by (dx, dy) pixels (+x right, +y down); what moves out is lost, what comes in is transparent. */
export function translate(image: Rgba, dx: number, dy: number): Rgba {
  const out = blank(image.width, image.height);
  for (let y = 0; y < image.height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= image.height) continue;
    for (let x = 0; x < image.width; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= image.width) continue;
      image.data.copy(out.data, (y * image.width + x) * 4, (sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4);
    }
  }
  return out;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
