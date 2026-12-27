/**
 * Client-side encryption with the Web Crypto API.
 *   key  = PBKDF2-SHA256(passphrase, random 16-byte salt, 250,000 iterations)
 *   data = AES-256-GCM with a random 12-byte IV
 * The envelope is plain JSON so the file can be inspected, but contains only ciphertext.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITERATIONS = 250_000;

export function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface Envelope {
  app: 'finance-dashboard';
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iter: number;
  alg: 'AES-256-GCM';
  salt: string;
  iv: string;
  ct: string;
}

export async function encryptText(plain: string, passphrase: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  if (!passphrase) throw new Error('Enter a passphrase first.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, enc.encode(plain)));
  const env: Envelope = {
    app: 'finance-dashboard',
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: iterations,
    alg: 'AES-256-GCM',
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ct: bytesToB64(ct),
  };
  return JSON.stringify(env);
}

export async function decryptText(envelopeText: string, passphrase: string): Promise<string> {
  let env: Envelope;
  try {
    env = JSON.parse(envelopeText) as Envelope;
  } catch {
    throw new Error('This is not an encrypted finance backup (could not read the file).');
  }
  if (env?.app !== 'finance-dashboard' || env.v !== 1 || !env.ct) {
    throw new Error('This file is not an encrypted backup from this app.');
  }
  if (!passphrase) throw new Error('Enter the passphrase used when the backup was created.');
  try {
    const key = await deriveKey(passphrase, b64ToBytes(env.salt), env.iter);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(env.iv) as BufferSource }, key, b64ToBytes(env.ct) as BufferSource);
    return dec.decode(plain);
  } catch {
    throw new Error('Wrong passphrase, or the file is corrupted.');
  }
}
