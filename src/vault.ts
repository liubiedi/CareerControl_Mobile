import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { requireNativeModule } from 'expo';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { randomHex, seal, unseal } from './crypto';
import { deleteSchedule, eraseScheduleKey, pauseSchedule, updateSchedule } from './schedule-store';
import { unregisterScheduledSearch } from './schedule-task';
import { openWorkspace, type Workspace } from './database';

const native = requireNativeModule<{
  getDirectory(): Promise<string>;
  getProfile(): Promise<string | null>;
  saveProfile(id: string): Promise<void>;
  databaseExists(): Promise<boolean>;
  clear(): Promise<void>;
}>('CareerDeviceStorage');
const vaultSlot = 'career-vault';
const biometricSlot = 'career-biometric';
const secretOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const biometricOptions = {
  ...secretOptions,
  keychainService: 'career-control-biometric',
  requireAuthentication: true,
  authenticationPrompt: 'Unlock Career Control',
};

export const providerIds = ['openai', 'deepseek'] as const;
export type ProviderId = typeof providerIds[number];
export const credentialIds = [...providerIds, 'tavily'] as const;
export type CredentialId = typeof credentialIds[number];
export type ProviderCredential = { key: string; model: string };

type VaultRecord = {
  id: string;
  pepper: string;
  salt: string;
  encrypted: string;
  attempts: number;
  retryAfter: number;
  biometrics: boolean;
};
export type Session = { workspace: Workspace; key: string; biometrics: boolean };
export type VaultStep = 'Preparing device storage' | 'Protecting your PIN' | 'Creating the encrypted database'
  | 'Saving your workspace' | 'Reading your saved workspace' | 'Checking your PIN'
  | 'Waiting for biometrics' | 'Saving unlock status' | 'Opening the encrypted database';

export class Vault {
  static async load() {
    return new Vault(await native.getDirectory());
  }

  private constructor(private readonly directory: string) {}

  async status() {
    if (!await native.getProfile()) return { state: 'new', biometrics: false } as const;
    const record = await this.read();
    return record
      ? { state: 'locked', biometrics: record.biometrics } as const
      : { state: 'unavailable', biometrics: false } as const;
  }

  async setup(pin: string, onStep: (step: VaultStep) => void): Promise<Session> {
    onStep('Preparing device storage');
    if (await native.getProfile()) throw new Error('This installation already has a profile.');
    if (!/^\d{6,12}$/.test(pin)) throw new Error('Choose a PIN with 6 to 12 digits.');
    await this.clearLocalWorkspace();

    onStep('Protecting your PIN');
    const [key, salt, pepper] = await Promise.all([randomHex(32), randomHex(32), randomHex(32)]);
    const id = randomUUID();
    const encrypted = await seal(pin + pepper, salt, hexToBytes(key), true);
    onStep('Creating the encrypted database');
    const workspace = await openWorkspace(this.directory, key);
    try {
      onStep('Saving your workspace');
      await this.write({ id, salt, pepper, encrypted, attempts: 0, retryAfter: 0, biometrics: false });
      await native.saveProfile(id);
      return { workspace, key, biometrics: false };
    } catch (error) {
      await workspace.close();
      throw error;
    }
  }

  async unlock(pin: string, onStep: (step: VaultStep) => void): Promise<Session> {
    if (!/^\d{6,12}$/.test(pin)) throw new Error('Enter your 6 to 12 digit PIN.');
    onStep('Reading your saved workspace');
    const record = await this.requireRecord();
    const remaining = Math.ceil((record.retryAfter - Date.now()) / 1000);
    if (remaining > 0) throw new Error(`Try again in ${remaining} seconds.`);

    // Count the attempt before deriving the key so closing the app cannot skip it.
    const attempts = Math.min(record.attempts + 1, 15);
    const delay = attempts >= 5 ? Math.min(300, 2 ** (attempts - 4) * 5) : 0;
    onStep('Saving unlock status');
    await this.write({ ...record, attempts, retryAfter: Date.now() + delay * 1000 });
    onStep('Checking your PIN');
    let bytes: Uint8Array;
    try {
      bytes = await unseal(pin + record.pepper, record.salt, record.encrypted, true);
    } catch {
      throw new Error(delay ? `Incorrect PIN. Try again in ${delay} seconds.` : 'Incorrect PIN.');
    }
    const key = bytesToHex(bytes);
    bytes.fill(0);
    return this.open(record, key, onStep);
  }

  async unlockWithBiometrics(onStep: (step: VaultStep) => void): Promise<Session> {
    onStep('Reading your saved workspace');
    const record = await this.requireRecord();
    if (!record.biometrics) throw new Error('Biometric unlock is off.');
    onStep('Waiting for biometrics');
    const raw = await SecureStore.getItemAsync(biometricSlot, biometricOptions);
    const key = raw?.startsWith(record.id + ':') ? raw.slice(record.id.length + 1) : '';
    if (!key) throw new Error('Biometrics are unavailable. Unlock with your PIN.');
    return this.open(record, key, onStep);
  }

  async setBiometrics(enabled: boolean, session: Session) {
    const record = await this.requireRecord();
    if (enabled) {
      if (!SecureStore.canUseBiometricAuthentication()) {
        throw new Error('Set up Face ID or a supported fingerprint in your phone settings.');
      }
      await SecureStore.setItemAsync(biometricSlot, `${record.id}:${session.key}`, biometricOptions);
    } else {
      await SecureStore.deleteItemAsync(biometricSlot, biometricOptions);
    }
    await this.write({ ...record, biometrics: enabled });
  }

  async credential(id: CredentialId): Promise<ProviderCredential | null> {
    const raw = await SecureStore.getItemAsync('career-api-' + id, secretOptions);
    return raw ? JSON.parse(raw) : null;
  }

  saveCredential(id: CredentialId, credential: ProviderCredential | null) {
    return updateSchedule(async () => {
      await pauseSchedule();
      await this.writeCredential(id, credential);
    });
  }

  async reset() {
    await updateSchedule(async () => {
      await deleteSchedule().catch(() => {});
      await this.clearLocalWorkspace();
    });
    await unregisterScheduledSearch().catch(() => {});
  }

  private async clearLocalWorkspace() {
    // Keychain entries can survive an iOS uninstall. Clear them locally even
    // when starting a fresh profile, without waiting for the OS scheduler.
    await eraseScheduleKey();
    await native.clear();
    await SecureStore.deleteItemAsync(vaultSlot, secretOptions);
    await SecureStore.deleteItemAsync(biometricSlot, biometricOptions);
    for (const provider of credentialIds) await this.writeCredential(provider, null);
  }

  private async writeCredential(id: CredentialId, credential: ProviderCredential | null) {
    const slot = 'career-api-' + id;
    if (credential) await SecureStore.setItemAsync(slot, JSON.stringify(credential), secretOptions);
    else await SecureStore.deleteItemAsync(slot, secretOptions);
  }

  private async open(record: VaultRecord, key: string, onStep: (step: VaultStep) => void) {
    onStep('Saving unlock status');
    if (!await native.databaseExists()) throw new Error('The workspace database is unavailable.');
    await this.write({ ...record, attempts: 0, retryAfter: 0 });
    onStep('Opening the encrypted database');
    return { workspace: await openWorkspace(this.directory, key), key, biometrics: record.biometrics };
  }

  private async read(): Promise<VaultRecord | null> {
    const raw = await SecureStore.getItemAsync(vaultSlot, secretOptions);
    if (!raw) return null;
    const record = JSON.parse(raw) as VaultRecord;
    return record.id === await native.getProfile() ? record : null;
  }

  private async requireRecord() {
    const record = await this.read();
    if (!record) throw new Error('The workspace could not be unlocked.');
    return record;
  }

  private write(record: VaultRecord) {
    return SecureStore.setItemAsync(vaultSlot, JSON.stringify(record), secretOptions);
  }
}
