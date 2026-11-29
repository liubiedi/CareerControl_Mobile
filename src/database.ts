import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  applicationDraft, applicationIsApproved, applicationPacket, submissionReference,
  type ApplicationDraft, type ApplicationPacket,
} from './application';
import { deleteSchedule, pauseSchedule, updateSchedule } from './schedule-store';
import { unregisterScheduledSearch } from './schedule-task';
import {
  opportunityFields, type Backup, type Opportunity, type OpportunityFields,
} from './records';

import { careerWorkflow, jobConditions, listingKey, listingUrl, masterProfile, type CareerWorkflow, type JobConditions, type JobMatch, type MasterProfile } from './workflow';

const filename = 'career.db';

export async function openWorkspace(directory: string, key: string) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('The workspace key is invalid.');
  const db = await openDatabaseAsync(filename, { useNewConnection: true }, directory);
  try {
    const supported = await db.getFirstAsync('PRAGMA cipher_version');
    if (!supported) throw new Error('A SQLCipher-enabled native build is required.');
    await db.execAsync(`PRAGMA key = "x'${key}'";`);
    const schema = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if (schema?.user_version === 0) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          CREATE TABLE opportunities(
            id TEXT PRIMARY KEY NOT NULL,
            title TEXT NOT NULL,
            company TEXT NOT NULL,
            stage TEXT NOT NULL CHECK(stage IN ('saved','applied','interview','offer','closed')),
            link TEXT NOT NULL,
            notes TEXT NOT NULL,
            updatedAt TEXT NOT NULL
          );
          CREATE TABLE settings(id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
          PRAGMA user_version = 1;
        `);
      });
    } else if (schema?.user_version !== 1) {
      throw new Error('Update Career Control to open this database.');
    }
    return new Workspace(db);
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

export class Workspace {
  private pending: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: SQLiteDatabase) {}

  private run<T>(task: () => Promise<T>) {
    // SQLCipher keys are connection-specific. Keep operations and transactions on
    // the same keyed connection and wait for in-flight work before closing it.
    const result = this.pending.then(task);
    this.pending = result.catch(() => {});
    return result;
  }

  close() {
    return this.run(() => this.db.closeAsync());
  }

  list() {
    return this.run(() => this.db.getAllAsync<Opportunity>('SELECT * FROM opportunities ORDER BY updatedAt DESC, id'));
  }

  async save(fields: OpportunityFields, id?: string) {
    const row = { ...opportunityFields.parse(fields), id: id ?? randomUUID(), updatedAt: new Date().toISOString() };
    await this.run(() => writeOpportunity(this.db, row));
  }

  async remove(id: string) {
    await this.run(() => this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM opportunities WHERE id = ?', id);
      await this.db.runAsync('DELETE FROM settings WHERE id = ?', applicationKey(id));
    }));
  }

  async criteria() {
    return this.run(() => this.readCriteria());
  }

  career() {
    return this.run(() => this.readCareer());
  }

  saveConditions(conditions: JobConditions) {
    return this.run(async () => {
      const current = await this.readCareer();
      const value = jobConditions.parse(conditions);
      await updateSchedule(async () => {
        await pauseSchedule();
        await writeSetting(this.db, 'career', JSON.stringify({ ...current, conditions: value }));
      });
    });
  }

  saveMaster(master: MasterProfile) {
    return this.run(async () => {
      const current = await this.readCareer();
      if (!current.conditions) throw new Error('Save your job conditions first.');
      const value = masterProfile.parse(master);
      await updateSchedule(async () => {
        await pauseSchedule();
        await writeSetting(this.db, 'career', JSON.stringify({ ...current, master: value }));
      });
    });
  }

  saveMatch(match: JobMatch) {
    return this.run(async () => {
      const links = await this.db.getAllAsync<{ link: string }>("SELECT link FROM opportunities WHERE link <> ''");
      const key = listingKey(match.url);
      if (links.some(({ link }) => listingKey(link) === key)) return false;
      const fields = opportunityFields.parse({
        title: match.title, company: match.company, stage: 'saved', link: match.url,
        notes: [match.location, match.fit, ...match.gaps.map(gap => 'Verify: ' + gap)].filter(Boolean).join('\n\n'),
      });
      await writeOpportunity(this.db, { ...fields, id: randomUUID(), updatedAt: new Date().toISOString() });
      return true;
    });
  }

  application(id: string) {
    return this.run(() => this.readApplication(id));
  }

  saveApplication(id: string, draft: ApplicationDraft) {
    return this.run(async () => {
      const previous = await this.readApplication(id);
      if (previous?.submission) throw new Error('This application already has a submission record.');
      const destination = await this.applicationDestination(id);
      const packet = { ...applicationDraft.parse(draft), revision: randomUUID(), destination };
      await writeSetting(this.db, applicationKey(id), JSON.stringify(packet));
      return packet as ApplicationPacket;
    });
  }

  approveApplication(id: string, revision: string) {
    return this.run(async () => {
      const packet = await this.requireApplication(id, revision);
      const approved = { ...packet, approvedAt: packet.approvedAt ?? new Date().toISOString() };
      await writeSetting(this.db, applicationKey(id), JSON.stringify(approved));
      return approved;
    });
  }

  approvedApplication(id: string, revision: string) {
    return this.run(async () => {
      const packet = await this.requireApplication(id, revision);
      if (!applicationIsApproved(packet, revision, await this.applicationDestination(id))) {
        throw new Error('Approve this packet before sharing it or opening the job page.');
      }
      return packet;
    });
  }

  recordSubmission(id: string, revision: string, confirmation: string) {
    return this.run(async () => {
      const packet = await this.requireApplication(id, revision);
      if (!packet.approvedAt) throw new Error('Approve the current packet before recording a submission.');
      if (packet.submission) return packet;
      const recordedAt = new Date().toISOString();
      const submitted = { ...packet, submission: { recordedAt, reference: submissionReference.parse(confirmation) } };
      await this.db.withTransactionAsync(async () => {
        await writeSetting(this.db, applicationKey(id), JSON.stringify(submitted));
        await this.db.runAsync(
          "UPDATE opportunities SET stage = 'applied', updatedAt = ? WHERE id = ? AND stage = 'saved'",
          recordedAt, id,
        );
      });
      return submitted;
    });
  }

  private async requireApplication(id: string, revision: string) {
    const packet = await this.readApplication(id);
    if (!packet || packet.revision !== revision || packet.destination !== await this.applicationDestination(id)) {
      throw new Error('The packet or job link changed. Save and approve the current version.');
    }
    return packet;
  }

  private async applicationDestination(id: string) {
    const row = await this.db.getFirstAsync<{ link: string }>('SELECT link FROM opportunities WHERE id = ?', id);
    const link = listingUrl.safeParse(row?.link);
    if (!link.success) throw new Error('Save a complete HTTPS job link to prepare an application.');
    return link.data;
  }

  private async readApplication(id: string) {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE id = ?', applicationKey(id));
    return row ? applicationPacket.parse(JSON.parse(row.value)) : null;
  }

  snapshot() {
    return this.run(async () => ({
      opportunities: await this.db.getAllAsync<Opportunity>('SELECT * FROM opportunities ORDER BY updatedAt DESC, id'),
      criteria: await this.readCriteria(),
      career: await this.readCareer(),
      applications: Object.fromEntries((await this.db.getAllAsync<{ id: string; value: string }>(
        "SELECT id, value FROM settings WHERE id LIKE 'application:%'",
      )).map(row => [row.id.slice('application:'.length), applicationPacket.parse(JSON.parse(row.value))])),
    }));
  }

  restore(backup: Backup) {
    return this.run(() => updateSchedule(async () => {
      await deleteSchedule();
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync('DELETE FROM opportunities');
        await this.db.runAsync("DELETE FROM settings WHERE id LIKE 'application:%'");
        for (const row of backup.opportunities) await writeOpportunity(this.db, row);
        for (const [id, packet] of Object.entries(backup.applications ?? {})) {
          await writeSetting(this.db, applicationKey(id), JSON.stringify(packet));
        }
        await writeSetting(this.db, 'criteria', backup.criteria);
        if (backup.career) await writeSetting(this.db, 'career', JSON.stringify(backup.career));
        else await this.db.runAsync('DELETE FROM settings WHERE id = ?', 'career');
      });
      await unregisterScheduledSearch().catch(() => {});
    }));
  }

  private async readCareer(): Promise<CareerWorkflow> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE id = ?', 'career');
    return row ? careerWorkflow.parse(JSON.parse(row.value)) : {};
  }

  private async readCriteria() {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE id = ?', 'criteria');
    return row?.value ?? '';
  }
}

function writeOpportunity(db: SQLiteDatabase, row: Opportunity) {
  return db.runAsync(
    `INSERT INTO opportunities(id, title, company, stage, link, notes, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title=excluded.title, company=excluded.company,
     stage=excluded.stage, link=excluded.link, notes=excluded.notes, updatedAt=excluded.updatedAt`,
    row.id, row.title, row.company, row.stage, row.link, row.notes, row.updatedAt,
  );
}

function writeSetting(db: SQLiteDatabase, key: string, value: string) {
  return db.runAsync(
    'INSERT INTO settings(id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',
    key, value,
  );
}

function applicationKey(id: string) {
  return 'application:' + id;
}
