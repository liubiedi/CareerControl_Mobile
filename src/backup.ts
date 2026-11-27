import { utf8ToBytes } from '@noble/hashes/utils.js';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { randomHex, seal, unseal } from './crypto';
import { archiveSchema, backupSchema, type Backup } from './records';

const maxArchiveSize = 16 * 1024 * 1024;

export async function createBackupFile(backup: Backup, passphrase: string) {
  if (passphrase.length < 12 || passphrase.length > 128) {
    throw new Error('Choose a backup passphrase with 12 to 128 characters.');
  }
  const plaintext = utf8ToBytes(JSON.stringify(backup));
  try {
    if (plaintext.length * 2 + 250 > maxArchiveSize) throw new Error('This workspace is too large for a backup file.');
    const salt = await randomHex(32);
    const data = await seal(passphrase, salt, plaintext);
    const folder = new Directory(Paths.cache, randomUUID());
    folder.create();
    const file = new File(folder, `career-control-${new Date().toISOString().slice(0, 10)}.ccbackup`);
    try {
      file.create();
      file.write(JSON.stringify({ format: 'career-control-backup', version: 1, salt, data }));
      return { file, cleanup: () => { if (folder.exists) folder.delete(); } };
    } catch (error) {
      folder.delete();
      throw error;
    }
  } finally {
    plaintext.fill(0);
  }
}

export async function readBackupFile(file: File, passphrase: string) {
  if (file.size < 1 || file.size > maxArchiveSize) throw new Error('Choose a Career Control backup under 16 MB.');

  let archive: ReturnType<typeof archiveSchema.parse>;
  try {
    archive = archiveSchema.parse(JSON.parse(await file.text()));
  } catch {
    throw new Error('This file is not a supported Career Control backup.');
  }

  let plaintext: Uint8Array;
  try {
    plaintext = await unseal(passphrase, archive.salt, archive.data);
  } catch {
    throw new Error('The backup passphrase is incorrect or the file was damaged.');
  }
  try {
    return backupSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext)));
  } catch {
    throw new Error('The backup contains invalid workspace records.');
  } finally {
    plaintext.fill(0);
  }
}
