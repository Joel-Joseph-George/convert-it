/**
 * Password-based file encryption with the browser's Web Crypto API. Nothing
 * leaves the device and there is no way to recover a lost password.
 *
 * File format, version 1 (all integers big-endian):
 *
 *   offset  size  field
 *   0       4     magic "CVTE" (ConvertIt encrypted)
 *   4       1     format version = 1
 *   5       1     key derivation: 1 = PBKDF2-HMAC-SHA-256
 *   6       4     PBKDF2 iterations (uint32)
 *   10      16    salt (random)
 *   26      12    AES-GCM IV / nonce (random)
 *   38      …     AES-256-GCM ciphertext, with the 16-byte tag at the end
 *
 * The 38 header bytes are passed to AES-GCM as additional authenticated data,
 * so changing the version, iterations, salt or IV makes decryption fail just
 * like changing the ciphertext does.
 *
 * The plaintext is: name length (uint16) + the original file name (UTF-8) +
 * the file's bytes, so decrypting gives back the file under its own name
 * without the name showing in the encrypted file.
 *
 * Crypto choices:
 * - PBKDF2-HMAC-SHA-256 with 600,000 iterations, the OWASP Password Storage
 *   Cheat Sheet figure for PBKDF2-SHA-256. Argon2id would resist GPU guessing
 *   better but needs a WebAssembly dependency; PBKDF2 is built into every
 *   browser's Web Crypto, so the format stays dependency-free. The iteration
 *   count is stored in the file, so a later version can raise it and older
 *   files still open.
 * - A fresh 16-byte random salt per file, so the same password never gives the
 *   same key twice and precomputed tables don't help.
 * - A fresh 12-byte random IV per file from crypto.getRandomValues. Because the
 *   key is new for every file (new salt), a key/IV pair is never reused even
 *   if the random generator repeated an IV.
 * - AES-256-GCM: authenticated encryption, so a wrong password and any
 *   tampering are both detected rather than producing garbage output.
 */

export const MAGIC = new Uint8Array([0x43, 0x56, 0x54, 0x45]); // "CVTE"
export const FORMAT_VERSION = 1;
export const KDF_PBKDF2_SHA256 = 1;
/** OWASP's current recommendation for PBKDF2-HMAC-SHA-256. */
export const DEFAULT_ITERATIONS = 600_000;
/**
 * Bounds accepted when decrypting. The lower bound refuses files made to be
 * cheap to guess; the upper bound stops a crafted file from freezing the tab
 * with billions of iterations.
 */
export const MIN_ITERATIONS = 100_000;
export const MAX_ITERATIONS = 10_000_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const HEADER_BYTES = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES;
const TAG_BYTES = 16;
const MAX_NAME_BYTES = 1024;
/** File extension for encrypted files. */
export const ENCRYPTED_EXTENSION = 'cvte';

export class DecryptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecryptError';
  }
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number, usage: KeyUsage): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Does this look like a file made by encryptFile (right magic bytes)? */
export function isEncryptedFile(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

export interface EncryptOptions {
  /** For tests only; real files always use DEFAULT_ITERATIONS. */
  iterations?: number;
}

export async function encryptBytes(
  data: Uint8Array,
  fileName: string,
  password: string,
  { iterations = DEFAULT_ITERATIONS }: EncryptOptions = {},
): Promise<Uint8Array> {
  if (!password) throw new Error('Enter a password.');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const header = new Uint8Array(HEADER_BYTES);
  const view = new DataView(header.buffer);
  header.set(MAGIC, 0);
  header[4] = FORMAT_VERSION;
  header[5] = KDF_PBKDF2_SHA256;
  view.setUint32(6, iterations);
  header.set(salt, 10);
  header.set(iv, 10 + SALT_BYTES);

  let name = new TextEncoder().encode(fileName);
  if (name.length > MAX_NAME_BYTES) name = new TextEncoder().encode('file');
  const plain = new Uint8Array(2 + name.length + data.length);
  new DataView(plain.buffer).setUint16(0, name.length);
  plain.set(name, 2);
  plain.set(data, 2 + name.length);

  const key = await deriveKey(password, salt, iterations, 'encrypt');
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header, tagLength: 128 }, key, plain),
  );
  const out = new Uint8Array(HEADER_BYTES + cipher.length);
  out.set(header, 0);
  out.set(cipher, HEADER_BYTES);
  return out;
}

export interface Decrypted {
  fileName: string;
  data: Uint8Array;
}

export async function decryptBytes(file: Uint8Array, password: string): Promise<Decrypted> {
  if (!password) throw new DecryptError('Enter the password.');
  if (!isEncryptedFile(file)) throw new DecryptError('This is not a file encrypted with ConvertIt.');
  if (file.length < HEADER_BYTES + TAG_BYTES) throw new DecryptError('This encrypted file is cut short or damaged.');
  const header = file.slice(0, HEADER_BYTES);
  const view = new DataView(header.buffer);
  if (header[4] !== FORMAT_VERSION) throw new DecryptError(`This file uses format version ${header[4]}, which this version of ConvertIt can't open.`);
  if (header[5] !== KDF_PBKDF2_SHA256) throw new DecryptError('This file uses an unknown key derivation.');
  const iterations = view.getUint32(6);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new DecryptError('This encrypted file has an invalid header.');
  const salt = header.slice(10, 10 + SALT_BYTES);
  const iv = header.slice(10 + SALT_BYTES, HEADER_BYTES);

  const key = await deriveKey(password, salt, iterations, 'decrypt');
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header, tagLength: 128 }, key, file.subarray(HEADER_BYTES) as BufferSource),
    );
  } catch {
    // GCM can't tell a wrong key from changed bytes; both fail authentication.
    throw new DecryptError('Wrong password, or the file was changed or damaged.');
  }
  const nameLength = new DataView(plain.buffer, plain.byteOffset).getUint16(0);
  if (2 + nameLength > plain.length) throw new DecryptError('This encrypted file is damaged.');
  const fileName = new TextDecoder().decode(plain.subarray(2, 2 + nameLength));
  return { fileName: safeFileName(fileName), data: plain.subarray(2 + nameLength) };
}

/** Keep only a plain file name: no folders, no control characters. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const base = (name.split(/[/\\]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return base && base !== '.' && base !== '..' ? base : 'decrypted-file';
}

