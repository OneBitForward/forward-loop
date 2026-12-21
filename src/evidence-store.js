import { link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const projectIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const utcTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const schemaVersion = 1;

function transaction(database, operation) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function migrate(database) {
  transaction(database, () => {
    const { user_version: version } = database.prepare('PRAGMA user_version').get();
    if (version === schemaVersion) return;
    if (version !== 0) throw new Error(`Unsupported database schema version ${version}`);

    database.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL
      ) STRICT;

      CREATE TABLE evidence (
        project_id TEXT NOT NULL REFERENCES projects(id),
        source TEXT NOT NULL,
        source_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('report', 'check')),
        occurred_at TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        PRIMARY KEY (project_id, source, source_id)
      ) STRICT;

      PRAGMA user_version = ${schemaVersion};
    `);
  });
}

function requireProjectId(id) {
  if (typeof id !== 'string' || !projectIdPattern.test(id)) {
    throw new Error('Project ID must use lowercase letters, digits and hyphens between words');
  }
}

function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new Error(`${field} must be a non-empty string without NUL characters`);
  }
  return value.trim();
}

function validateEvidence(record, index) {
  const label = `Evidence record ${index + 1}`;
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`${label} must be an object`);
  }

  const { kind, occurredAt } = record;
  if (kind !== 'report' && kind !== 'check') {
    throw new Error(`${label} kind must be report or check`);
  }
  if (typeof occurredAt !== 'string' || !utcTimestampPattern.test(occurredAt)) {
    throw new Error(`${label} occurredAt must be a valid UTC timestamp`);
  }
  const timestamp = new Date(occurredAt);
  const canonicalInput = occurredAt.length === 20
    ? occurredAt.replace('Z', '.000Z')
    : occurredAt;
  if (!Number.isFinite(timestamp.getTime()) || timestamp.toISOString() !== canonicalInput) {
    throw new Error(`${label} occurredAt must be a valid UTC timestamp`);
  }

  return {
    source: requiredText(record.source, `${label} source`),
    sourceId: requiredText(record.sourceId, `${label} sourceId`),
    kind,
    occurredAt: timestamp.toISOString(),
    excerpt: requiredText(record.excerpt, `${label} excerpt`),
  };
}

export class EvidenceStore {
  #database;

  constructor(path) {
    this.#database = new DatabaseSync(path, { timeout: 5000 });
    try {
      migrate(this.#database);
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() {
    this.#database.close();
  }

  addProject(id, name) {
    requireProjectId(id);
    const project = { id, name: requiredText(name, 'Project name') };
    this.#database.prepare('INSERT INTO projects (id, name) VALUES (?, ?)')
      .run(project.id, project.name);
    return project;
  }

  listProjects() {
    return this.#database.prepare('SELECT id, name FROM projects ORDER BY id').all();
  }

  #requireProject(id) {
    requireProjectId(id);
    if (!this.#database.prepare('SELECT 1 FROM projects WHERE id = ?').get(id)) {
      throw new Error(`Unknown project ${id}`);
    }
  }

  importEvidence(projectId, input) {
    if (!Array.isArray(input)) throw new Error('Evidence import must be a JSON array');
    const records = Array.from(input, validateEvidence);

    return transaction(this.#database, () => {
      this.#requireProject(projectId);
      const insert = this.#database.prepare(`
        INSERT INTO evidence (project_id, source, source_id, kind, occurred_at, excerpt)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (project_id, source, source_id) DO NOTHING
      `);
      const find = this.#database.prepare(`
        SELECT kind, occurred_at AS occurredAt, excerpt FROM evidence
        WHERE project_id = ? AND source = ? AND source_id = ?
      `);
      let imported = 0;
      for (const { source, sourceId, kind, occurredAt, excerpt } of records) {
        const { changes } = insert.run(projectId, source, sourceId, kind, occurredAt, excerpt);
        if (changes) {
          imported += changes;
          continue;
        }

        const existing = find.get(projectId, source, sourceId);
        if (existing.kind !== kind || existing.occurredAt !== occurredAt || existing.excerpt !== excerpt) {
          throw new Error(`Conflicting evidence for ${source}/${sourceId} in ${projectId}`);
        }
      }
      return { imported, duplicates: records.length - imported };
    });
  }

  listEvidence(projectId) {
    this.#requireProject(projectId);
    return this.#database.prepare(`
      SELECT source, source_id AS sourceId, kind, occurred_at AS occurredAt, excerpt
      FROM evidence WHERE project_id = ?
      ORDER BY occurred_at, source, source_id
    `).all(projectId);
  }

  async backupTo(path) {
    const destination = resolve(path);
    const directory = await mkdtemp(join(dirname(destination), '.forward-loop-backup-'));
    const snapshot = join(directory, 'snapshot.sqlite');
    try {
      await backup(this.#database, snapshot);
      // Publish the completed snapshot in the same filesystem without overwriting an existing file.
      await link(snapshot, destination);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
