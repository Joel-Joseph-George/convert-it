import QRCode from 'qrcode';
import type { InstantOptions, InstantOutput, InstantTool } from './types';

export interface WifiDetails {
  ssid: string;
  password?: string;
  encryption: 'WPA' | 'WEP' | 'nopass';
  hidden?: boolean;
}

export interface ContactDetails {
  name: string;
  phone?: string;
  email?: string;
  organisation?: string;
}

/** Wi-Fi QR fields escape \ ; , : and " with a backslash. */
const wifiEscape = (s: string): string => s.replace(/([\\;,:"])/g, '\\$1');

/** The text phones read to join a Wi-Fi network: WIFI:T:WPA;S:name;P:pass;; */
export function wifiPayload(w: WifiDetails): string {
  const parts = [`T:${w.encryption}`, `S:${wifiEscape(w.ssid)}`];
  if (w.encryption !== 'nopass' && w.password) parts.push(`P:${wifiEscape(w.password)}`);
  if (w.hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}

/** vCard text values escape \ , ; and line breaks. */
const vcardEscape = (s: string): string => s.replace(/([\\,;])/g, '\\$1').replace(/\r\n|\r|\n/g, '\\n');

/** A vCard 3.0 contact. "Ada King Lovelace" → N:Lovelace;Ada King;;; */
export function vcardPayload(c: ContactDetails): string {
  const name = c.name.trim().replace(/\s+/g, ' ');
  const words = name.split(' ');
  const family = words.length > 1 ? (words.pop() as string) : '';
  const given = words.join(' ');
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vcardEscape(family)};${vcardEscape(given)};;;`, `FN:${vcardEscape(name)}`];
  if (c.organisation?.trim()) lines.push(`ORG:${vcardEscape(c.organisation.trim())}`);
  if (c.phone?.trim()) lines.push(`TEL;TYPE=CELL:${c.phone.trim()}`);
  if (c.email?.trim()) lines.push(`EMAIL:${c.email.trim()}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** "#abc" or "#aabbcc" → "#aabbcc"; anything else → null. */
export function normalizeColor(value: unknown): string | null {
  const s = String(value ?? '').trim().replace(/^(?!#)/, '#').toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`;
  return null;
}

/** What the QR code encodes, from the text box and the options. Empty when there's nothing yet. */
export function qrPayload(text: string, o: InstantOptions): string {
  if (o.type === 'wifi') {
    const ssid = String(o.ssid ?? '').trim();
    if (!ssid) return '';
    const enc = o.encryption === 'WEP' || o.encryption === 'nopass' ? o.encryption : 'WPA';
    return wifiPayload({ ssid, password: String(o.wifiPassword ?? ''), encryption: enc, hidden: o.hidden === true });
  }
  if (o.type === 'contact') {
    const name = String(o.contactName ?? '').trim();
    if (!name) return '';
    return vcardPayload({
      name,
      phone: String(o.phone ?? ''),
      email: String(o.email ?? ''),
      organisation: String(o.organisation ?? ''),
    });
  }
  return text.trim();
}

type Level = 'L' | 'M' | 'Q' | 'H';

function qrSettings(o: InstantOptions, dark: string, light: string): QRCode.QRCodeToStringOptions {
  const level = (['L', 'M', 'Q', 'H'] as const).find((l) => l === o.errorCorrection) ?? ('M' as Level);
  const width = Math.min(2048, Math.max(64, Number(o.size) || 512));
  return { errorCorrectionLevel: level, margin: 2, width, color: { dark, light } };
}

export async function qrSvg(payload: string, o: InstantOptions, dark = '#000000', light = '#ffffff'): Promise<string> {
  return QRCode.toString(payload, { ...qrSettings(o, dark, light), type: 'svg' });
}

async function qrPng(payload: string, o: InstantOptions, dark: string, light: string): Promise<Blob> {
  const url = await QRCode.toDataURL(payload, { ...qrSettings(o, dark, light), type: 'image/png' } as QRCode.QRCodeToDataURLOptions);
  const binary = atob(url.slice(url.indexOf(',') + 1));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/png' });
}

export const qrCode: InstantTool = {
  async run(input, options) {
    const payload = qrPayload(input.text, options);
    if (!payload) {
      if (options.type === 'wifi') return [{ kind: 'message', tone: 'info', text: 'Enter the network name (SSID) in the options.' }];
      if (options.type === 'contact') return [{ kind: 'message', tone: 'info', text: 'Enter a name in the options.' }];
      return [];
    }
    const dark = normalizeColor(options.foreground);
    const light = normalizeColor(options.background);
    if (!dark || !light) {
      return [{ kind: 'message', tone: 'error', text: 'Colours must be hex values like #000000 or #fff.' }];
    }
    try {
      const svg = await qrSvg(payload, options, dark, light);
      const png = await qrPng(payload, options, dark, light);
      const what = options.type === 'wifi' ? 'Wi-Fi network' : options.type === 'contact' ? 'contact card' : 'text';
      const out: InstantOutput[] = [
        { kind: 'image', label: 'QR code', blob: png, filename: 'qr-code.png', alt: `QR code for the ${what}` },
        { kind: 'file', label: 'SVG, scales to any size', blob: new Blob([svg], { type: 'image/svg+xml' }), filename: 'qr-code.svg' },
      ];
      // The Wi-Fi text holds the password: don't put it on screen.
      if (options.type !== 'wifi') out.push({ kind: 'text', label: 'Encoded text', text: payload });
      return out;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return [{ kind: 'message', tone: 'error', text: /too big|amount of data/i.test(message) ? 'Too much text for a QR code. Shorten it or lower the error correction.' : message }];
    }
  },
};
