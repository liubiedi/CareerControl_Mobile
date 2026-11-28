import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  opportunityFields, type Backup, type Opportunity, type OpportunityFields,
} from './records';

import { careerWorkflow, jobConditions, listingKey, masterProfile, type CareerWorkflow, type JobConditions, type JobMatch, type MasterProfile } from './workflow';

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
    await this.run(() => this.db.runAsync('DELETE FROM opportunities WHERE id = ?', id));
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
      await writeSetting(this.db, 'career', JSON.stringify({ ...current, conditions: jobConditions.parse(conditions) }));
    });
  }

  saveMaster(master: MasterProfile) {
    return this.run(async () => {
      const current = await this.readCareer();
      if (!current.conditions) throw new Error('Save your job conditions first.');
      await writeSetting(this.db, 'career', JSON.stringify({ ...current, master: masterProfile.parse(master) }));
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

  snapshot() {
    return this.run(async () => ({
      opportunities: await this.db.getAllAsync<Opportunity>('SELECT * FROM opportunities ORDER BY updatedAt DESC, id'),
      criteria: await this.readCriteria(),
      career: await this.readCareer(),
    }));
  }

  restore(backup: Backup) {
    return this.run(() => this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM opportunities');
      for (const row of backup.opportunities) await writeOpportunity(this.db, row);
      await writeSetting(this.db, 'criteria', backup.criteria);
      if (backup.career) await writeSetting(this.db, 'career', JSON.stringify(backup.career));
      else await this.db.runAsync('DELETE FROM settings WHERE id = ?', 'career');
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
