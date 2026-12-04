import { formatBytes, type InstantOutput, type InstantTool } from './types';

/**
 * Image metadata (EXIF) viewer: camera, lens, exposure, date, size, rotation,
 * software and GPS of each photo. Read with exifr, the same reader "Remove
 * photo metadata" uses, with the same settings, so both tools agree on whether
 * a photo has metadata. The map link is only a link: nothing is fetched.
 */

type Tags = Record<string, unknown>;

/** The exifr settings of imageMetadata.ts `readMetadata`. */
const PARSE_OPTIONS = {
  tiff: true,
  exif: true,
  gps: true,
  xmp: true,
  iptc: true,
  icc: false,
  jfif: false,
  ihdr: false,
} as const;

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 0.004 → "1/250 s", 0.5 → "1/2 s", 2 → "2 s", 1.3 → "1.3 s". */
export function formatExposure(seconds: number): string {
  if (!(seconds > 0)) return '';
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`;
  return `1/${Math.round(1 / seconds)} s`;
}

/** 2.8 → "f/2.8", 8 → "f/8". */
export function formatAperture(fNumber: number): string {
  return `f/${Number(fNumber.toFixed(1))}`;
}

/** 4.25 (and 26 for 35 mm) → "4.3 mm (26 mm in 35 mm terms)". */
export function formatFocalLength(mm: number, equiv35?: number): string {
  const base = `${Number(mm.toFixed(1))} mm`;
  return equiv35 && Math.round(equiv35) !== Math.round(mm) ? `${base} (${Math.round(equiv35)} mm in 35 mm terms)` : base;
}

export function validCoordinates(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

/** "52.522000° N, 13.400000° E". */
export function formatCoordinates(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(6)}° ${latitude < 0 ? 'S' : 'N'}`;
  const lon = `${Math.abs(longitude).toFixed(6)}° ${longitude < 0 ? 'W' : 'E'}`;
  return `${lat}, ${lon}`;
}

/** A link to the spot on openstreetmap.org, with a marker. Built locally; nothing is fetched. */
export function openStreetMapLink(latitude: number, longitude: number, zoom = 16): string {
  const lat = latitude.toFixed(6);
  const lon = longitude.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`;
}

function formatDate(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toLocaleString();
  return text(value);
}

/** Any metadata value as one short line, for the "all fields" table. */
export function describeValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value) ?? '';
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return `(${value.byteLength} bytes of data)`;
  if (Array.isArray(value)) {
    const shown = value.slice(0, 12).map((v) => describeValue(v)).join(', ');
    return value.length > 12 ? `${shown}, … (${value.length} values)` : shown;
  }
  if (typeof value === 'object') {
    const json = JSON.stringify(value);
    return json.length > 200 ? `${json.slice(0, 200)}…` : json;
  }
  if (typeof value === 'number') return String(Number(value.toFixed(6)));
  const s = String(value).trim();
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

export interface PhotoSummary {
  camera?: string;
  lens?: string;
  shutter?: string;
  aperture?: string;
  iso?: string;
  focalLength?: string;
  taken?: string;
  orientation?: string;
  software?: string;
  location?: { latitude: number; longitude: number; altitude?: number };
}

/** The fields worth showing first, from exifr's merged output. */
export function summarize(tags: Tags): PhotoSummary {
  const make = text(tags.Make);
  const model = text(tags.Model);
  // Many cameras repeat the make in the model ("Canon" + "Canon EOS R5").
  const camera = make && model && model.toLowerCase().startsWith(make.toLowerCase()) ? model : [make, model].filter(Boolean).join(' ');
  const lensMake = text(tags.LensMake);
  const lensModel = text(tags.LensModel) ?? text(tags.Lens);
  const lens =
    lensMake && lensModel && !lensModel.toLowerCase().startsWith(lensMake.toLowerCase())
      ? `${lensMake} ${lensModel}`
      : lensModel;
  const exposure = num(tags.ExposureTime);
  const fNumber = num(tags.FNumber) ?? num(tags.ApertureValue);
  const isoValue = num(tags.ISO) ?? num(Array.isArray(tags.ISO) ? tags.ISO[0] : undefined) ?? num(tags.PhotographicSensitivity);
  const focal = num(tags.FocalLength);
  const latitude = num(tags.latitude);
  const longitude = num(tags.longitude);
  const orientation = tags.Orientation;
  return {
    camera: camera || undefined,
    lens,
    shutter: exposure ? formatExposure(exposure) : undefined,
    aperture: fNumber ? formatAperture(fNumber) : undefined,
    iso: isoValue ? `ISO ${Math.round(isoValue)}` : undefined,
    focalLength: focal ? formatFocalLength(focal, num(tags.FocalLengthIn35mmFormat)) : undefined,
    taken: formatDate(tags.DateTimeOriginal ?? tags.CreateDate ?? tags.DateTimeDigitized ?? tags.ModifyDate),
    orientation: typeof orientation === 'number' ? String(orientation) : text(orientation),
    software: text(tags.Software) ?? text(tags.CreatorTool),
    location:
      latitude !== undefined && longitude !== undefined && validCoordinates(latitude, longitude)
        ? { latitude, longitude, altitude: num(tags.GPSAltitude) }
        : undefined,
  };
}

async function pixelSize(file: File, tags: Tags | undefined): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = `${bitmap.width} × ${bitmap.height} px`;
    bitmap.close();
    return size;
  } catch {
    const w = num(tags?.ExifImageWidth) ?? num(tags?.ImageWidth);
    const h = num(tags?.ExifImageHeight) ?? num(tags?.ImageHeight);
    return w && h ? `${w} × ${h} px` : undefined;
  }
}

async function readTags(file: File): Promise<Tags | undefined> {
  try {
    const exifr = (await import('exifr')).default;
    const tags = (await exifr.parse(file, PARSE_OPTIONS)) as Tags | undefined;
    return tags && Object.keys(tags).length > 0 ? tags : undefined;
  } catch {
    return undefined;
  }
}

const CLEAN_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const CLEAN_EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' } as const;

/**
 * The same photo without its metadata, for sharing. Uses the lossless strip of
 * "Remove photo metadata" (keeps the pixels and the rotation), so only JPEG,
 * PNG and WebP are possible.
 */
async function cleanCopy(file: File, label: (what: string) => string): Promise<InstantOutput> {
  const { detectKind, stripMetadata } = await import('@/features/engines/imageMetadata');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectKind(bytes);
  if (!kind) {
    return {
      kind: 'message',
      tone: 'info',
      text: `A copy without metadata can only be made from JPEG, PNG or WebP. Convert ${file.name} to JPG with the Image Converter first; converting also drops the metadata.`,
    };
  }
  const clean = stripMetadata(bytes);
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return {
    kind: 'file',
    label: label('Copy without metadata'),
    blob: new Blob([clean.slice().buffer], { type: CLEAN_MIME[kind] }),
    filename: `${base}_clean.${CLEAN_EXT[kind]}`,
    detail: 'camera, date, location and other details removed; the picture is unchanged',
  };
}

async function describeFile(
  file: File,
  label: (what: string) => string,
  removeMetadata: boolean,
): Promise<InstantOutput[]> {
  const tags = await readTags(file);
  const dimensions = await pixelSize(file, tags);
  const basics: string[][] = [
    ['File', file.name],
    ['File size', formatBytes(file.size)],
  ];
  if (dimensions) basics.push(['Dimensions', dimensions]);

  if (!tags) {
    return [
      {
        kind: 'message',
        tone: 'info',
        text: `${file.name} has no metadata: no camera, date, location or other EXIF data was found.`,
      },
      { kind: 'table', label: label('File'), columns: ['Field', 'Value'], rows: basics },
    ];
  }

  const info = summarize(tags);
  const outputs: InstantOutput[] = [];
  if (removeMetadata) outputs.push(await cleanCopy(file, label));
  const exposure = [
    { label: 'Shutter', value: info.shutter },
    { label: 'Aperture', value: info.aperture },
    { label: 'ISO', value: info.iso?.replace('ISO ', '') },
    { label: 'Focal length', value: info.focalLength?.replace(/ \(.*\)$/, '') },
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));
  if (exposure.length > 0) outputs.push({ kind: 'stats', items: exposure });

  const rows: string[][] = [...basics];
  const add = (field: string, value: string | undefined): void => {
    if (value) rows.push([field, value]);
  };
  add('Camera', info.camera);
  add('Lens', info.lens);
  add('Exposure', [info.shutter, info.aperture, info.iso].filter(Boolean).join(' · ') || undefined);
  add('Focal length', info.focalLength);
  add('Date taken', info.taken);
  add('Orientation', info.orientation);
  add('Software', info.software);
  if (info.location) {
    add('GPS location', formatCoordinates(info.location.latitude, info.location.longitude));
    if (info.location.altitude !== undefined) add('Altitude', `${Number(info.location.altitude.toFixed(1))} m`);
  }
  outputs.push({ kind: 'table', label: label('Photo details'), columns: ['Field', 'Value'], rows });

  if (info.location) {
    outputs.push({
      kind: 'link',
      label: `${file.name} was taken at ${formatCoordinates(info.location.latitude, info.location.longitude)}`,
      text: 'Open in OpenStreetMap',
      href: openStreetMapLink(info.location.latitude, info.location.longitude),
    });
  } else {
    outputs.push({ kind: 'message', tone: 'info', text: `${file.name} has no GPS location.` });
  }

  const all = Object.entries(tags)
    .map(([key, value]) => [key, describeValue(value)])
    .filter(([, value]) => value !== '');
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
  outputs.push({
    kind: 'table',
    label: label(`All metadata (${all.length} fields)`),
    columns: ['Tag', 'Value'],
    rows: all,
    filename: `${base}_metadata.csv`,
  });
  return outputs;
}

export const exifViewer: InstantTool = {
  async run(input, options) {
    const removeMetadata = options.removeMetadata !== false;
    const files = input.files ?? [];
    if (files.length === 0) return [];
    const many = files.length > 1;
    const outputs: InstantOutput[] = [];
    for (const file of files) {
      outputs.push(...(await describeFile(file, (what) => (many ? `${file.name}: ${what}` : what), removeMetadata)));
    }
    return outputs;
  },
};
