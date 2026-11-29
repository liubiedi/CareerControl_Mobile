import { requireNativeModule } from 'expo';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import type { JobSearchInput } from './career-ai';
import { randomHex } from './crypto';
import { jobSchedule, nextScheduledSearch, scheduledSearchInput, scheduledSearchTimeZone, type JobSchedule } from './job-schedule';
import { jobMatch, listingKey, type JobMatch } from './workflow';

const native = requireNativeModule<{
  getDirectory(): Promise<string>;
  getProfile(): Promise<string | null>;
}>('CareerDeviceStorage');
const keySlot = 'career-scheduled-search';
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const leaseDuration = 3 * 60_000;

type ScheduleRow = {
  config: string;
  revision: string;
  inputs: string | null;
  nextAt: number;
  zone: string;
  lease: string | null;
  leaseUntil: number;
  matches: string | null;
  lastRun: number | null;
  problem: string | null;
};
export type ScheduledSearchStatus = {
  config: JobSchedule;
  paused: boolean;
  nextAt: number;
  running: boolean;
  matches: JobMatch[] | null;
  lastRun: number | null;
  problem: string | null;
};

let changes: Promise<unknown> = Promise.resolve();

export function updateSchedule<T>(operation: () => Promise<T>) {
  const result = changes.then(operation);
  changes = result.catch(() => {});
  return result;
}

async function withStore<T>(operation: (db: SQLiteDatabase) => Promise<T>, create = false): Promise<T | null> {
  const profile = await native.getProfile();
  if (!profile) return null;
  const stored = await SecureStore.getItemAsync(keySlot, options);
  let key = stored?.startsWith(profile + ':') ? stored.slice(profile.length + 1) : '';
  if (!key && create) {
    key = await randomHex(32);
    await SecureStore.setItemAsync(keySlot, profile + ':' + key, options);
  }
  if (!key) return null;
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('The scheduled search storage key is invalid.');
  const db = await openDatabaseAsync('career-search.db', { useNewConnection: true }, await native.getDirectory());
  try {
    if (!await db.getFirstAsync('PRAGMA cipher_version')) throw new Error('Scheduled search requires SQLCipher.');
    await db.execAsync(`PRAGMA key = "x'${key}'"; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;`);
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS job_schedule(
        id INTEGER PRIMARY KEY CHECK(id = 1),
        config TEXT NOT NULL,
        revision TEXT NOT NULL,
        inputs TEXT,
        nextAt INTEGER NOT NULL,
        zone TEXT NOT NULL,
        lease TEXT,
        leaseUntil INTEGER NOT NULL DEFAULT 0,
        matches TEXT,
        lastRun INTEGER,
        problem TEXT
      )
    `);
    return await operation(db);
  } finally {
    await db.closeAsync();
  }
}

function read(db: SQLiteDatabase) {
  return db.getFirstAsync<ScheduleRow>('SELECT * FROM job_schedule WHERE id = 1');
}

export async function readSchedule() {
  return withStore(async db => {
    const row = await read(db);
    if (!row) return null;
    return {
      config: jobSchedule.parse(JSON.parse(row.config)),
      paused: row.inputs === null,
      nextAt: row.nextAt,
      running: row.leaseUntil > Date.now(),
      matches: row.matches === null ? null : z.array(jobMatch).parse(JSON.parse(row.matches)),
      lastRun: row.lastRun,
      problem: row.problem,
    } satisfies ScheduledSearchStatus;
  });
}

export async function saveSchedule(config: JobSchedule, input: JobSearchInput) {
  const settings = jobSchedule.parse(config);
  const inputs = JSON.stringify(scheduledSearchInput.parse(input));
  const serialized = JSON.stringify(settings);
  await withStore(async db => {
    const row = await read(db);
    if (row?.config === serialized && row.inputs === inputs) return;
    const previous = row && jobSchedule.parse(JSON.parse(row.config));
    const sameTiming = previous && previous.hour === settings.hour &&
      previous.days.join() === settings.days.join() && row.zone === scheduledSearchTimeZone();
    await db.runAsync(
      `INSERT INTO job_schedule (id, config, revision, inputs, nextAt, zone) VALUES (1, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET config=excluded.config, revision=excluded.revision, inputs=excluded.inputs,
         nextAt=excluded.nextAt, zone=excluded.zone,
         matches=CASE WHEN inputs=excluded.inputs THEN matches END,
         lastRun=CASE WHEN inputs=excluded.inputs THEN lastRun END,
         problem=CASE WHEN inputs=excluded.inputs THEN problem END`,
      serialized, randomUUID(), inputs, sameTiming ? row.nextAt : nextScheduledSearch(settings, Date.now()), scheduledSearchTimeZone(),
    );
  }, true);
}

export async function pauseSchedule() {
  await withStore(db => db.runAsync(
    'UPDATE job_schedule SET revision=?, inputs=NULL, matches=NULL, lastRun=NULL, problem=NULL WHERE id=1 AND inputs IS NOT NULL',
    randomUUID(),
  ));
}

export async function deleteSchedule() {
  await withStore(db => db.runAsync('DELETE FROM job_schedule WHERE id=1'));
}

export async function eraseScheduleKey() {
  await SecureStore.deleteItemAsync(keySlot, options);
}

export async function claimScheduledSearch() {
  return withStore(async db => {
    const row = await read(db);
    if (!row?.inputs) return null;
    const now = Date.now();
    const config = jobSchedule.parse(JSON.parse(row.config));
    const zone = scheduledSearchTimeZone();
    if (row.zone !== zone) {
      await db.runAsync(
        'UPDATE job_schedule SET nextAt=?, zone=? WHERE id=1 AND zone=? AND revision=? AND leaseUntil<=?',
        nextScheduledSearch(config, now), zone, row.zone, row.revision, now,
      );
      return null;
    }
    if (row.nextAt > now || row.leaseUntil > now) return null;
    const claim = {
      config, revision: row.revision, lease: randomUUID(),
      input: scheduledSearchInput.parse(JSON.parse(row.inputs)),
    };
    const update = await db.runAsync(
      `UPDATE job_schedule SET lease=?, leaseUntil=? WHERE id=1
       AND revision=? AND nextAt<=? AND leaseUntil<=?`,
      claim.lease, now + leaseDuration, row.revision, now, now,
    );
    return update.changes ? claim : null;
  });
}

type Claim = NonNullable<Awaited<ReturnType<typeof claimScheduledSearch>>>;

export async function finishScheduledSearch(claim: Claim, result: { matches: JobMatch[] } | { problem: string }) {
  return withStore(async db => {
    const previous = (await read(db))?.matches;
    const previousLinks = new Set(previous
      ? z.array(jobMatch).parse(JSON.parse(previous)).map(match => listingKey(match.url))
      : []);
    const now = Date.now();
    const update = await db.runAsync(
      `UPDATE job_schedule SET nextAt=?, zone=?, lastRun=?, problem=?, matches=COALESCE(?, matches),
       lease=NULL, leaseUntil=0 WHERE id=1 AND lease=? AND revision=?`,
      nextScheduledSearch(claim.config, now), scheduledSearchTimeZone(), now,
      'problem' in result ? result.problem : null,
      'matches' in result ? JSON.stringify(result.matches) : null,
      claim.lease, claim.revision,
    );
    if (!update.changes) {
      await db.runAsync('UPDATE job_schedule SET lease=NULL, leaseUntil=0 WHERE id=1 AND lease=?', claim.lease);
      return false;
    }
    return 'matches' in result && result.matches.some(match => !previousLinks.has(listingKey(match.url)));
  });
}

export async function releaseScheduledSearch(claim: Claim) {
  await withStore(db => db.runAsync(
    'UPDATE job_schedule SET lease=NULL, leaseUntil=0 WHERE id=1 AND lease=?', claim.lease,
  ));
}
