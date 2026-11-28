import { z } from 'zod';
import { ApiError } from './http-security';

const envelopeSchema = z
  .object({
    v: z.literal(1),
    iv: z.string(),
    data: z.string(),
  })
  .strict();
const encoder = new TextEncoder();
const base64 = (value: Uint8Array) =>
  btoa(Array.from(value, (b) => String.fromCharCode(b)).join(''));
function bytes(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
export async function emailDigest(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(value)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function emailKeyFingerprint(key: string) {
  return (await emailDigest(key)).slice(0, 24);
}
async function importKey(key: string) {
  return crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}
export async function sealEventEmail(
  value: string,
  key: string,
  context: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(context),
    },
    await importKey(key),
    encoder.encode(value),
  );
  return JSON.stringify({
    v: 1,
    iv: base64(iv),
    data: base64(new Uint8Array(encrypted)),
  });
}
export async function openEventEmail(
  value: string,
  key: string,
  context: string,
) {
  try {
    const envelope = envelopeSchema.parse(JSON.parse(value));
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes(envelope.iv),
        additionalData: encoder.encode(context),
      },
      await importKey(key),
      bytes(envelope.data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new ApiError(
      'This email cannot be opened with the current configuration.',
      503,
    );
  }
}
