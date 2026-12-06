import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/**
 * Password hashing with scrypt, a memory-hard function from node:crypto.
 * The stored string names its own parameters (`scrypt$N$r$p$salt$hash`), so
 * the cost can be raised later without breaking existing hashes.
 */

const ALGORITHM = 'scrypt';
const COST = 32768;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const STORED_PARTS = 6;
// scrypt needs 128 * N * r bytes (32 MiB here), which is exactly Node's default limit.
const MAX_MEMORY_BYTES = 64 * 1024 * 1024;
// A stored value may name a lower cost (older hashes) but never a higher one than we can afford.
const MAX_ACCEPTED_COST = COST;

interface ScryptParameters {
  cost: number;
  blockSize: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

function deriveKey(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, { ...options, maxmem: MAX_MEMORY_BYTES }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function isPowerOfTwo(value: number): boolean {
  return value > 1 && (value & (value - 1)) === 0;
}

function parseStored(stored: string): ScryptParameters | null {
  const parts = stored.split('$');
  if (parts.length !== STORED_PARTS) return null;
  const [algorithm, cost, blockSize, parallelism, salt, hash] = parts;
  if (algorithm !== ALGORITHM) return null;
  const parsed = {
    cost: Number(cost),
    blockSize: Number(blockSize),
    parallelism: Number(parallelism),
    salt: Buffer.from(salt ?? '', 'base64'),
    hash: Buffer.from(hash ?? '', 'base64'),
  };
  const sane =
    isPowerOfTwo(parsed.cost) &&
    parsed.cost <= MAX_ACCEPTED_COST &&
    parsed.blockSize === BLOCK_SIZE &&
    parsed.parallelism === PARALLELISM &&
    parsed.salt.length === SALT_BYTES &&
    parsed.hash.length === KEY_BYTES;
  return sane ? parsed : null;
}

/**
 * Hashes a password for storage.
 *
 * @param password - The password as the person typed it
 * @returns `scrypt$N$r$p$salt$hash`, salt and hash in base64
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await deriveKey(password, salt, { N: COST, r: BLOCK_SIZE, p: PARALLELISM });
  return [
    ALGORITHM,
    COST,
    BLOCK_SIZE,
    PARALLELISM,
    salt.toString('base64'),
    hash.toString('base64'),
  ].join('$');
}

/**
 * Checks a password against a stored hash in constant time.
 *
 * @param password - The password as the person typed it
 * @param stored - A value written by hashPassword
 * @returns true only when the password matches; false for any malformed stored value
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseStored(stored);
  if (!parsed) return false;
  const candidate = await deriveKey(password, parsed.salt, {
    N: parsed.cost,
    r: parsed.blockSize,
    p: parsed.parallelism,
  });
  return timingSafeEqual(candidate, parsed.hash);
}

let dummyHash: Promise<string> | undefined;

/**
 * Spends the same time as checking a real password. Called when the email is
 * unknown or the account is locked, so response time does not reveal which.
 *
 * @param password - The password the person typed
 */
export async function spendPasswordCheckTime(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(SALT_BYTES).toString('base64'));
  await verifyPassword(password, await dummyHash);
}
