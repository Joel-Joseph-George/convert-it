/** One image file directory: tags are keys such as `t256` (width). Wider than utif2's own type so tests can build one. */
export interface TiffDir {
  [tag: string]: unknown;
}

/** Picking and checking the pages of a TIFF before decoding them (runs in the TIFF worker). */

export interface TiffLimits {
  /** Most pixels in one page. */
  maxPixels: number;
  /** Most pages. */
  maxPages: number;
}

function first(ifd: TiffDir, tag: number): number | undefined {
  const value = ifd[`t${tag}`];
  return Array.isArray(value) && typeof value[0] === 'number' ? value[0] : undefined;
}

/**
 * The full-size pages of a TIFF, in order, without thumbnails (NewSubfileType
 * bit 0) or entries without a size. Refuses pages over the size limit, so a
 * small file can't make us allocate gigabytes.
 */
export function tiffPageSizes<T extends TiffDir>(ifds: T[], limits: TiffLimits): { ifd: T; width: number; height: number }[] {
  const pages: { ifd: T; width: number; height: number }[] = [];
  for (const ifd of ifds) {
    const width = first(ifd, 256);
    const height = first(ifd, 257);
    if (!width || !height) continue;
    if ((first(ifd, 254) ?? 0) & 1) continue;
    if (width * height > limits.maxPixels) {
      throw new Error(
        `A page is ${width} × ${height} pixels, too large to open here (the limit is ${Math.round(limits.maxPixels / 1e6)} megapixels).`,
      );
    }
    pages.push({ ifd, width, height });
  }
  if (pages.length === 0) throw new Error('This TIFF has no pictures we can read.');
  if (pages.length > limits.maxPages) throw new Error(`This TIFF has ${pages.length} pages; up to ${limits.maxPages} can be added.`);
  return pages;
}
