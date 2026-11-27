import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  AESSealedData, AESEncryptionKey, aesDecryptAsync, aesEncryptAsync, getRandomBytesAsync,
} from 'expo-crypto';

export async function randomHex(size: number) {
  return bytesToHex(await getRandomBytesAsync(size));
}

export async function seal(secret: string, salt: string, value: Uint8Array, localPin = false) {
  const bytes = await deriveKey(secret, salt, localPin);
  try {
    const key = await AESEncryptionKey.import(bytes);
    const sealed = await aesEncryptAsync(value, key);
    return bytesToHex(await sealed.combined());
  } finally {
    bytes.fill(0);
  }
}

export async function unseal(secret: string, salt: string, sealed: string, localPin = false) {
  const bytes = await deriveKey(secret, salt, localPin);
  try {
    const key = await AESEncryptionKey.import(bytes);
    return await aesDecryptAsync(AESSealedData.fromCombined(hexToBytes(sealed)), key);
  } finally {
    bytes.fill(0);
  }
}

async function deriveKey(secret: string, salt: string, localPin: boolean) {
  const password = utf8ToBytes(secret);
  try {
    return await scryptAsync(password, hexToBytes(salt), { N: localPin ? 2 ** 14 : 2 ** 16, r: 8, p: localPin ? 1 : 2, dkLen: 32 });
  } finally {
    password.fill(0);
  }
}
