/**
 * Password and passphrase generation. Every random choice comes from
 * crypto.getRandomValues through `randomIndex`, which uses rejection sampling
 * so each character or word is exactly equally likely (a plain `% n` would
 * favour the first few entries).
 */

export const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~',
} as const;
export type SetName = keyof typeof SETS;

/** Characters people confuse when reading a password aloud or copying it by hand. */
const LOOK_ALIKES = /[Il1O0o]/g;

export type RandomSource = (bytes: Uint32Array) => Uint32Array;
const cryptoSource: RandomSource = (bytes) => crypto.getRandomValues(bytes);

/** A uniformly random integer in [0, n). */
export function randomIndex(n: number, random: RandomSource = cryptoSource): number {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError('n must be a positive integer up to 2^32');
  // Largest multiple of n that fits in 32 bits: values at or above it are redrawn.
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    const value = random(buf)[0] as number;
    if (value < limit) return value % n;
  }
}

export interface PasswordOptions {
  length: number;
  sets: SetName[];
  avoidLookAlikes?: boolean;
}

export function poolFor(options: Pick<PasswordOptions, 'sets' | 'avoidLookAlikes'>): string {
  let pool = options.sets.map((s) => SETS[s]).join('');
  if (options.avoidLookAlikes) pool = pool.replace(LOOK_ALIKES, '');
  return pool;
}

/**
 * A password with at least one character from each chosen set (when the length
 * allows), the rest drawn from all of them, then shuffled.
 */
export function generatePassword(options: PasswordOptions, random: RandomSource = cryptoSource): string {
  const length = Math.max(4, Math.min(256, Math.floor(options.length)));
  const sets = options.sets.length ? options.sets : (['lower'] as SetName[]);
  const pick = (chars: string): string => chars[randomIndex(chars.length, random)] as string;
  const strip = (chars: string): string => (options.avoidLookAlikes ? chars.replace(LOOK_ALIKES, '') : chars);
  const pool = poolFor({ sets, avoidLookAlikes: options.avoidLookAlikes });
  const chars: string[] = [];
  for (const set of sets.slice(0, length)) chars.push(pick(strip(SETS[set])));
  while (chars.length < length) chars.push(pick(pool));
  // Fisher–Yates, so the guaranteed characters aren't always at the start.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1, random);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join('');
}

export interface PassphraseOptions {
  words: number;
  separator: string;
  capitalize?: boolean;
  addNumber?: boolean;
}

export function generatePassphrase(wordlist: readonly string[], options: PassphraseOptions, random: RandomSource = cryptoSource): string {
  const count = Math.max(3, Math.min(20, Math.floor(options.words)));
  const words: string[] = [];
  for (let i = 0; i < count; i++) {
    const word = wordlist[randomIndex(wordlist.length, random)] as string;
    words.push(options.capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word);
  }
  if (options.addNumber) {
    const at = randomIndex(words.length, random);
    words[at] = `${words[at]}${randomIndex(10, random)}`;
  }
  return words.join(options.separator);
}

/** Entropy in bits of a generated password: length × log2(pool size). */
export function passwordEntropy(length: number, poolSize: number): number {
  return poolSize <= 1 ? 0 : length * Math.log2(poolSize);
}

/** Entropy in bits of a generated passphrase. */
export function passphraseEntropy(words: number, listSize: number, addNumber = false): number {
  const extra = addNumber ? Math.log2(words) + Math.log2(10) : 0;
  return words * Math.log2(listSize) + extra;
}

/**
 * Rough strength of a password someone typed (not generated): length times
 * the size of the character classes used. It overrates dictionary words, so it
 * only ever says how strong a password could be at best.
 */
export function typedPasswordBits(password: string): number {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(password)) pool += 33;
  return pool === 0 ? 0 : [...password].length * Math.log2(pool);
}

export type Strength = 'Very weak' | 'Weak' | 'Fair' | 'Strong' | 'Very strong';

export function strengthLabel(bits: number): Strength {
  if (bits < 28) return 'Very weak';
  if (bits < 40) return 'Weak';
  if (bits < 60) return 'Fair';
  if (bits < 100) return 'Strong';
  return 'Very strong';
}
