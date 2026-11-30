import { inflateSync } from 'node:zlib';

/**
 * A small PNG reader for the pixel checks of the e2e tests (body fit design 12.2): 8-bit grey, RGB and RGBA images without interlacing,
 * which is what Playwright's `page.screenshot` writes. It uses `node:zlib` only, so no dependency is added. Test helper: the page itself
 * never reads pixels back.
 */
export interface Pixels { width: number; height: number; data: Uint8Array }

export function decodePng(file: Buffer): Pixels {
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let offset = 8;
  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const parts: Buffer[] = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('ascii', offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]!; colorType = body[9]!; interlace = body[12]!;
    } else if (type === 'IDAT') parts.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (depth !== 8 || interlace !== 0 || ![0, 2, 6].includes(colorType)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colorType}, interlace ${interlace})`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(parts));
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? out[y * stride + x - channels]! : 0;
      const up = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const upLeft = y > 0 && x >= channels ? out[(y - 1) * stride + x - channels]! : 0;
      let value = raw[line + x]!;
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`);
      out[y * stride + x] = value & 255;
    }
  }
  // To RGBA.
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (channels === 1) { data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = out[i]!; data[4 * i + 3] = 255; }
    else { data[4 * i] = out[i * channels]!; data[4 * i + 1] = out[i * channels + 1]!; data[4 * i + 2] = out[i * channels + 2]!; data[4 * i + 3] = channels === 4 ? out[i * channels + 3]! : 255; }
  }
  return { width, height, data };
}

/** The mean colour of the (2 r + 1) squared pixels around `(x, y)`, clamped at the edges. */
export function meanColor(image: Pixels, x: number, y: number, r = 1): [number, number, number] {
  let sum: [number, number, number] = [0, 0, 0];
  let count = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const px = Math.min(image.width - 1, Math.max(0, Math.round(x) + dx));
      const py = Math.min(image.height - 1, Math.max(0, Math.round(y) + dy));
      const i = 4 * (py * image.width + px);
      sum = [sum[0] + image.data[i]!, sum[1] + image.data[i + 1]!, sum[2] + image.data[i + 2]!];
      count++;
    }
  }
  return [sum[0] / count, sum[1] / count, sum[2] / count];
}

/** Euclidean distance of two colours. */
export const colorDistance = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** The number of pixels within `tolerance` of a colour. */
export function countNear(image: Pixels, color: readonly number[], tolerance: number): number {
  let n = 0;
  for (let i = 0; i < image.width * image.height; i++) {
    if (colorDistance([image.data[4 * i]!, image.data[4 * i + 1]!, image.data[4 * i + 2]!], color) <= tolerance) n++;
  }
  return n;
}
