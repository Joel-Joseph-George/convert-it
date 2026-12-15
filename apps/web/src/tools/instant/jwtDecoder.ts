import type { InstantOutput, InstantTool } from './types';

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: unknown;
  signature: string;
}

/** Base64url (no padding) to text, as UTF-8. */
export function base64UrlDecode(part: string): string {
  if (!/^[A-Za-z0-9_-]*$/.test(part)) throw new Error('contains characters that are not Base64url');
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * Split a JWT and decode its header and payload. This only reads the token; it
 * does not check the signature, so nothing here proves the token is genuine.
 */
export function decodeJwt(token: string): DecodedJwt {
  const cleaned = token.trim().replace(/^Bearer\s+/i, '');
  const parts = cleaned.split('.');
  if (parts.length === 5) throw new Error('This is an encrypted token (JWE, five parts). Its contents can only be read with the key.');
  if (parts.length !== 3) throw new Error(`A JWT has three parts separated by dots; this has ${parts.length}.`);
  const [h, p, s] = parts as [string, string, string];
  let header: unknown;
  try {
    header = JSON.parse(base64UrlDecode(h));
  } catch (err) {
    throw new Error(`The header can't be read: ${err instanceof Error ? err.message : String(err)}.`, { cause: err });
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('The header is not a JSON object.');
  let payload: unknown;
  let payloadText: string;
  try {
    payloadText = base64UrlDecode(p);
  } catch (err) {
    throw new Error(`The payload can't be read: ${err instanceof Error ? err.message : String(err)}.`, { cause: err });
  }
  try {
    payload = JSON.parse(payloadText);
  } catch {
    payload = payloadText;
  }
  return { header: header as Record<string, unknown>, payload, signature: s };
}

const TIME_CLAIMS: [string, string][] = [
  ['exp', 'Expires'],
  ['nbf', 'Not before'],
  ['iat', 'Issued'],
];

export function formatLocal(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' });
}

/** Rough "in 3 hours" / "5 days ago" from now. */
export function relative(seconds: number, now = Date.now()): string {
  const diff = seconds * 1000 - now;
  const abs = Math.abs(diff);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * 86400e3],
    ['month', 30 * 86400e3],
    ['day', 86400e3],
    ['hour', 3600e3],
    ['minute', 60e3],
    ['second', 1e3],
  ];
  const [unit, ms] = units.find(([, size]) => abs >= size) ?? ['second', 1e3];
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(diff / ms), unit);
}

export const jwtDecoder: InstantTool = {
  run(input) {
    if (!input.text.trim()) return [];
    const out: InstantOutput[] = [
      {
        kind: 'message',
        tone: 'info',
        text: 'Decoded only: the signature is NOT verified, so this does not prove the token is genuine or unchanged. Anyone can make a token that decodes like this.',
      },
    ];
    let jwt: DecodedJwt;
    try {
      jwt = decodeJwt(input.text);
    } catch (err) {
      out.push({ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) });
      return out;
    }
    const claims = jwt.payload && typeof jwt.payload === 'object' ? (jwt.payload as Record<string, unknown>) : {};
    const now = Date.now();
    const exp = claims.exp;
    if (typeof exp === 'number') {
      out.push(
        exp * 1000 < now
          ? { kind: 'message', tone: 'error', text: `Expired ${relative(exp, now)} (${formatLocal(exp)}).` }
          : { kind: 'message', tone: 'ok', text: `Not expired: expires ${relative(exp, now)} (${formatLocal(exp)}).` },
      );
    }
    const times = TIME_CLAIMS.filter(([claim]) => typeof claims[claim] === 'number').map(([claim, label]) => {
      const v = claims[claim] as number;
      return { label: `${label} (${claim})`, value: `${formatLocal(v)} · ${relative(v, now)}` };
    });
    if (typeof jwt.header.alg === 'string') times.unshift({ label: 'Algorithm (alg)', value: jwt.header.alg });
    if (jwt.header.alg === 'none') out.push({ kind: 'message', tone: 'error', text: 'This token is unsigned (alg "none"). Never trust it.' });
    if (times.length) out.push({ kind: 'stats', items: times });
    out.push({ kind: 'text', label: 'Header', text: JSON.stringify(jwt.header, null, 2) });
    out.push({
      kind: 'text',
      label: 'Payload',
      text: typeof jwt.payload === 'string' ? jwt.payload : JSON.stringify(jwt.payload, null, 2),
      filename: 'jwt-payload.json',
      mime: 'application/json',
    });
    out.push({ kind: 'text', label: 'Signature (not verified)', text: jwt.signature || '(empty)' });
    return out;
  },
};
