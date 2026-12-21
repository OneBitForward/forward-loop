import { link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const projectIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const utcTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const groupPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const schemaVersion = 2;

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
    if (version < 0 || version > schemaVersion) {
      throw new Error(`Unsupported database schema version ${version}`);
    }

    if (version === 0) database.exec(`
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

    `);

    database.exec(`
      ALTER TABLE evidence ADD COLUMN group_key TEXT;
      ALTER TABLE evidence ADD COLUMN reporter_id TEXT;
      ALTER TABLE evidence ADD COLUMN reproduced INTEGER CHECK (reproduced IN (0, 1));
      CREATE INDEX evidence_group ON evidence (project_id, group_key);

      CREATE TABLE quarantined_evidence (
        project_id TEXT NOT NULL REFERENCES projects(id),
        input TEXT NOT NULL,
        reason TEXT NOT NULL,
        PRIMARY KEY (project_id, input)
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

function requireGroupKey(key) {
  if (typeof key !== 'string' || !groupPattern.test(key)) {
    throw new Error('Group must be workflow/failure-signature using lowercase letters, digits and hyphens');
  }
  return key;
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

  if (record.reporterId !== undefined && kind !== 'report') {
    throw new Error(`${label} reporterId applies only to reports`);
  }
  if (record.reproduced !== undefined && (kind !== 'check' || typeof record.reproduced !== 'boolean')) {
    throw new Error(`${label} reproduced must be a boolean on a check`);
  }

  return {
    groupKey: record.group === undefined ? null : requireGroupKey(record.group),
    reporterId: record.reporterId === undefined ? null : requiredText(record.reporterId, `${label} reporterId`),
    reproduced: record.reproduced === undefined ? null : Number(record.reproduced),
    source: requiredText(record.source, `${label} source`),
    sourceId: requiredText(record.sourceId, `${label} sourceId`),
    kind,
    occurredAt: timestamp.toISOString(),
    excerpt: requiredText(record.excerpt, `${label} excerpt`),
  };
}

class EvidenceConflictError extends Error {}

function textList(values, field) {
  if (!Array.isArray(values)) throw new Error(`${field} must be an array of strings`);
  return Array.from(values, value => requiredText(value, field));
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
      let imported = 0;
      for (const record of records) imported += Number(this.#importRecord(projectId, record));
      return { imported, duplicates: records.length - imported };
    });
  }

  #importRecord(projectId, record) {
    const { source, sourceId, kind, occurredAt, excerpt, groupKey, reporterId, reproduced } = record;
    const { changes } = this.#database.prepare(`
      INSERT INTO evidence
        (project_id, source, source_id, kind, occurred_at, excerpt, group_key, reporter_id, reproduced)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (project_id, source, source_id) DO NOTHING
    `).run(projectId, source, sourceId, kind, occurredAt, excerpt, groupKey, reporterId, reproduced);
    if (changes) return true;

    const existing = this.#database.prepare(`
      SELECT kind, occurred_at AS occurredAt, excerpt, reporter_id AS reporterId, reproduced
      FROM evidence WHERE project_id = ? AND source = ? AND source_id = ?
    `).get(projectId, source, sourceId);
    if (existing.kind !== kind || existing.occurredAt !== occurredAt || existing.excerpt !== excerpt ||
        (existing.reporterId !== null && reporterId !== null && existing.reporterId !== reporterId) ||
        (existing.reproduced !== null && reproduced !== null && existing.reproduced !== reproduced)) {
      throw new EvidenceConflictError(`Conflicting evidence for ${source}/${sourceId} in ${projectId}`);
    }

    // Fill in metadata on older rows while preserving the operator's group edits.
    if (groupKey !== null || reporterId !== null || reproduced !== null) {
      this.#database.prepare(`
        UPDATE evidence
        SET group_key = coalesce(group_key, ?), reporter_id = coalesce(reporter_id, ?),
            reproduced = coalesce(reproduced, ?)
        WHERE project_id = ? AND source = ? AND source_id = ?
      `).run(groupKey, reporterId, reproduced, projectId, source, sourceId);
    }
    return false;
  }

  intakeEvidence(projectId, input) {
    if (!Array.isArray(input)) throw new Error('Evidence intake must be a JSON array');
    return transaction(this.#database, () => {
      this.#requireProject(projectId);
      const result = { imported: 0, duplicates: 0, quarantined: 0 };
      for (const [index, raw] of input.entries()) {
        let record;
        let failure;
        try {
          record = validateEvidence(raw, index);
        } catch (error) {
          failure = error;
        }
        if (!failure) {
          try {
            const added = this.#importRecord(projectId, record);
            result[added ? 'imported' : 'duplicates']++;
          } catch (error) {
            if (!(error instanceof EvidenceConflictError)) throw error;
            failure = error;
          }
        }
        if (failure) {
          this.#database.prepare(`
            INSERT INTO quarantined_evidence (project_id, input, reason) VALUES (?, ?, ?)
            ON CONFLICT (project_id, input) DO NOTHING
          `).run(projectId, JSON.stringify(raw) ?? 'null', failure.message);
          result.quarantined++;
        }
      }
      return result;
    });
  }

  listQuarantine(projectId) {
    this.#requireProject(projectId);
    return this.#database.prepare(`
      SELECT input, reason FROM quarantined_evidence WHERE project_id = ? ORDER BY input
    `).all(projectId).map(({ input, reason }) => ({ input: JSON.parse(input), reason }));
  }

  listGroups(projectId) {
    this.#requireProject(projectId);
    return this.#database.prepare(`
      SELECT group_key AS "group", count(*) AS evidenceCount,
        count(DISTINCT reporter_id) AS independentReports,
        max(coalesce(reproduced, 0)) AS reproduced
      FROM evidence WHERE project_id = ? AND group_key IS NOT NULL
      GROUP BY group_key ORDER BY group_key
    `).all(projectId).map(group => ({ ...group, reproduced: Boolean(group.reproduced) }));
  }

  moveEvidence(projectId, source, sourceId, group) {
    this.#requireProject(projectId);
    requireGroupKey(group);
    const { changes } = this.#database.prepare(`
      UPDATE evidence SET group_key = ?
      WHERE project_id = ? AND source = ? AND source_id = ?
    `).run(group, projectId, source, sourceId);
    if (!changes) throw new Error('Evidence was not found in this project');
    return { moved: changes };
  }

  mergeGroups(projectId, from, to) {
    this.#requireProject(projectId);
    requireGroupKey(from);
    requireGroupKey(to);
    if (from === to) throw new Error('Choose different source and destination groups');
    const { changes } = this.#database.prepare(`
      UPDATE evidence SET group_key = ? WHERE project_id = ? AND group_key = ?
    `).run(to, projectId, from);
    if (!changes) throw new Error(`Unknown group ${from} in ${projectId}`);
    return { moved: changes };
  }

  draftProposal(projectId, group, input) {
    this.#requireProject(projectId);
    requireGroupKey(group);
    const evidence = this.#database.prepare(`
      SELECT source, source_id AS sourceId, excerpt, reporter_id AS reporterId, reproduced
      FROM evidence WHERE project_id = ? AND group_key = ?
      ORDER BY occurred_at, source, source_id
    `).all(projectId, group);
    const independentReports = new Set(evidence.map(record => record.reporterId).filter(Boolean)).size;
    const reproduced = evidence.some(record => record.reproduced === 1);
    if (!reproduced && independentReports < 2) {
      throw new Error('A draft needs a reproduced failure or reports from two distinct reporters');
    }

    return {
      status: 'draft',
      projectId,
      group,
      title: requiredText(input?.title, 'Proposal title'),
      scope: requiredText(input?.scope, 'Proposal scope'),
      cost: requiredText(input?.cost, 'Estimated cost'),
      unknowns: textList(input?.unknowns, 'Unknowns'),
      alternatives: textList(input?.alternatives, 'Alternatives'),
      independentReports,
      reproduced,
      evidence: evidence.map(({ source, sourceId, excerpt }) => ({ source, sourceId, excerpt })),
    };
  }

  listEvidence(projectId) {
    this.#requireProject(projectId);
    return this.#database.prepare(`
      SELECT source, source_id AS sourceId, kind, occurred_at AS occurredAt, excerpt, group_key AS "group"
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
