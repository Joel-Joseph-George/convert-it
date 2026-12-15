/**
 * Checks on a TIFF's structure before UTIF reads it. UTIF follows the chain
 * of image directories (IFDs) and their sub-directories without a visited
 * set, and allocates whatever a tag's count claims: a 30-byte file with a
 * directory that points at itself, or a tag claiming four billion values,
 * would freeze the tab. These checks walk the same directories UTIF does and
 * refuse such files.
 */

/** Bytes per value of each TIFF field type (1–13, the ones UTIF reads). */
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
/** Tags whose values point at more directories (SubIFDs, EXIF, GPS, DNG private data, Hasselblad). */
const POINTER_TAGS = new Set([330, 34665, 34853, 50740, 61440]);
/** More directories than any real file has (a page and a few thumbnails, EXIF and GPS each). */
export const MAX_TIFF_DIRECTORIES = 64;
const MAX_DEPTH = 4;
const MAX_ENTRIES = 1024;

export class TiffStructureError extends Error {}

/** Throws TiffStructureError if the file's directories loop, nest too deep, or claim more data than the file holds. */
export function checkTiffStructure(data: Uint8Array): void {
  if (data.length < 8) throw new TiffStructureError('too short');
  const le = data[0] === 0x49 && data[1] === 0x49;
  if (!le && !(data[0] === 0x4d && data[1] === 0x4d)) throw new TiffStructureError('not a TIFF');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (at: number) => view.getUint16(at, le);
  const u32 = (at: number) => view.getUint32(at, le);
  const seen = new Set<number>();

  const directory = (offset: number, depth: number): number => {
    if (depth > MAX_DEPTH) throw new TiffStructureError('directories nest too deep');
    if (seen.has(offset)) throw new TiffStructureError('directories loop');
    seen.add(offset);
    if (seen.size > MAX_TIFF_DIRECTORIES) throw new TiffStructureError('too many directories');
    if (offset < 8 || offset + 2 > data.length) throw new TiffStructureError('directory outside the file');
    const count = u16(offset);
    if (count > MAX_ENTRIES || offset + 2 + count * 12 + 4 > data.length) throw new TiffStructureError('directory runs past the end');
    for (let n = 0; n < count; n++) {
      const at = offset + 2 + n * 12;
      const tag = u16(at);
      const type = u16(at + 2);
      const values = u32(at + 4);
      const size = TYPE_SIZE[type];
      if (!size) throw new TiffStructureError(`unknown field type ${type}`);
      const bytes = values * size;
      if (bytes > data.length) throw new TiffStructureError('a field claims more data than the file has');
      const valueAt = bytes <= 4 ? at + 8 : u32(at + 8);
      if (valueAt + bytes > data.length) throw new TiffStructureError('a field points past the end');
      if (POINTER_TAGS.has(tag) && (type === 4 || type === 13)) {
        for (let j = 0; j < values; j++) directory(u32(valueAt + j * 4), depth + 1);
      }
    }
    return u32(offset + 2 + count * 12);
  };

  // The main chain: page 1, page 2, ... (0 ends it).
  let next = u32(4);
  while (next !== 0) next = directory(next, 0);
}

/** Largest strip or tile side we let UTIF allocate, beyond the picture's own size. */
const TILE_SLACK = 1024;

/**
 * Checks on the directory to decode: sane channel count, bit depth and tile
 * size, so UTIF's buffers stay in proportion to the picture.
 */
export function checkTiffImage(ifd: Record<string, unknown>, width: number, height: number): void {
  const first = (key: string): number => {
    const v = ifd[key];
    return Array.isArray(v) && typeof v[0] === 'number' ? v[0] : 0;
  };
  const samples = first('t277') || 1;
  if (samples > 5) throw new TiffStructureError('too many colour channels');
  const bits = ifd.t258;
  if (Array.isArray(bits) && bits.some((b) => typeof b !== 'number' || b > 32)) throw new TiffStructureError('unsupported bit depth');
  const tileW = first('t322');
  const tileH = first('t323');
  if (tileW > Math.max(width, TILE_SLACK) || tileH > Math.max(height, TILE_SLACK)) throw new TiffStructureError('tiles larger than the picture');
  const rows = first('t278');
  if (rows > Math.max(height, TILE_SLACK) && rows !== 0xffffffff) throw new TiffStructureError('strips larger than the picture');
}
