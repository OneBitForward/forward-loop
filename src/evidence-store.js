import { link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const projectIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const utcTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const groupPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const schemaVersion = 5;

export class ReviewError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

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

    if (version < 2) database.exec(`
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

    `);

    if (version < 3) database.exec(`
      CREATE TABLE proposals (
        id INTEGER PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        group_key TEXT NOT NULL
      ) STRICT;
      CREATE INDEX proposal_project_group ON proposals (project_id, group_key, id);

      CREATE TABLE proposal_revisions (
        proposal_id INTEGER NOT NULL REFERENCES proposals(id),
        revision INTEGER NOT NULL CHECK (revision > 0),
        draft TEXT NOT NULL CHECK (json_valid(draft)),
        created_at TEXT NOT NULL,
        PRIMARY KEY (proposal_id, revision)
      ) STRICT;

      CREATE TABLE proposal_decisions (
        proposal_id INTEGER NOT NULL,
        revision INTEGER NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('approved', 'declined', 'refined')),
        actor TEXT NOT NULL,
        reason TEXT NOT NULL,
        decided_at TEXT NOT NULL,
        PRIMARY KEY (proposal_id, revision),
        FOREIGN KEY (proposal_id, revision) REFERENCES proposal_revisions(proposal_id, revision)
      ) STRICT;

    `);

    if (version < 4) database.exec(`
      CREATE TABLE notification_outbox (
        id INTEGER PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        kind TEXT NOT NULL CHECK (kind IN ('digest', 'blocker')),
        event_key TEXT NOT NULL,
        message TEXT NOT NULL,
        queued_at TEXT NOT NULL,
        UNIQUE (project_id, kind, event_key)
      ) STRICT;
    `);

    if (version < 5) database.exec(`
      CREATE TABLE approved_tasks (
        proposal_id INTEGER NOT NULL,
        revision INTEGER NOT NULL,
        task TEXT NOT NULL CHECK (json_valid(task)),
        PRIMARY KEY (proposal_id, revision),
        FOREIGN KEY (proposal_id, revision) REFERENCES proposal_decisions(proposal_id, revision)
      ) STRICT;

      CREATE TABLE simulated_task_outcomes (
        proposal_id INTEGER NOT NULL,
        revision INTEGER NOT NULL,
        result TEXT NOT NULL CHECK (json_valid(result)),
        PRIMARY KEY (proposal_id, revision),
        FOREIGN KEY (proposal_id, revision) REFERENCES approved_tasks(proposal_id, revision)
      ) STRICT;
    `);

    database.exec(`PRAGMA user_version = ${schemaVersion}`);
  });
}

function requireProjectId(id) {
  if (typeof id !== 'string' || !projectIdPattern.test(id)) {
    throw new Error('Project ID must use lowercase letters, digits and hyphens between words');
  }
}

function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim() || !value.isWellFormed() || value.includes('\0')) {
    throw new ReviewError(`${field} must contain valid, non-empty Unicode text without NUL characters`);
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

function positiveInteger(value, field) {
  const number = typeof value === 'string' && /^[1-9][0-9]*$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new ReviewError(`${field} must be a positive integer`);
  }
  return number;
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
    const project = this.#database.prepare('SELECT id, name FROM projects WHERE id = ?').get(id);
    if (!project) {
      throw new ReviewError(`Unknown project ${id}`, 404);
    }
    return project;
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
      throw new ReviewError('A draft needs a reproduced failure or reports from two distinct reporters');
    }

    const requirements = input?.requirements === undefined ? {} : {
      requirements: {
        constraints: textList(input.requirements?.constraints, 'Constraints'),
        acceptanceTest: requiredText(input.requirements?.acceptanceTest, 'Acceptance test'),
      },
    };

    return {
      status: 'draft',
      projectId,
      group,
      title: requiredText(input?.title, 'Proposal title'),
      scope: requiredText(input?.scope, 'Proposal scope'),
      cost: requiredText(input?.cost, 'Estimated cost'),
      unknowns: textList(input?.unknowns, 'Unknowns'),
      alternatives: textList(input?.alternatives, 'Alternatives'),
      ...requirements,
      independentReports,
      reproduced,
      evidence: evidence.map(({ source, sourceId, excerpt }) => ({ source, sourceId, excerpt })),
    };
  }

  #saveRevision(id, revision, draft) {
    this.#database.prepare(`
      INSERT INTO proposal_revisions (proposal_id, revision, draft, created_at) VALUES (?, ?, ?, ?)
    `).run(id, revision, JSON.stringify(draft), new Date().toISOString());
  }

  createProposal(projectId, group, input) {
    return transaction(this.#database, () => {
      const draft = this.draftProposal(projectId, group, input);
      const previous = this.#database.prepare(`
        SELECT p.id, r.draft, d.outcome FROM proposals p
        JOIN proposal_revisions r ON r.proposal_id = p.id
        LEFT JOIN proposal_decisions d ON d.proposal_id = p.id AND d.revision = r.revision
        WHERE p.project_id = ? AND p.group_key = ?
        ORDER BY p.id DESC, r.revision DESC LIMIT 1
      `).get(projectId, group);

      if (previous && !previous.outcome) {
        throw new Error(`Proposal ${previous.id} is awaiting a decision for this group`);
      }
      const previousDraft = previous && JSON.parse(previous.draft);
      const completesLegacyApproval = previous?.outcome === 'approved' && !previousDraft.requirements && draft.requirements;
      if (previousDraft && !completesLegacyApproval &&
          previousDraft.reproduced === draft.reproduced &&
          previousDraft.independentReports === draft.independentReports &&
          JSON.stringify(previousDraft.evidence) === JSON.stringify(draft.evidence)) {
        throw new Error(`Proposal ${previous.id} already records a decision for this evidence`);
      }

      const { lastInsertRowid: id } = this.#database.prepare(`
        INSERT INTO proposals (project_id, group_key) VALUES (?, ?)
      `).run(projectId, group);
      this.#saveRevision(id, 1, draft);
      return this.showProposal(projectId, id);
    });
  }

  listProposals(projectId = null) {
    return this.#database.prepare(`
      SELECT p.id, p.project_id AS projectId, projects.name AS projectName,
        json_extract(r.draft, '$.title') AS title, json_extract(r.draft, '$.scope') AS scope,
        json_array_length(r.draft, '$.evidence') AS evidenceCount, r.revision, d.outcome
      FROM proposals p
      JOIN projects ON projects.id = p.project_id
      JOIN proposal_revisions r ON r.proposal_id = p.id AND r.revision = (
        SELECT max(revision) FROM proposal_revisions WHERE proposal_id = p.id
      )
      LEFT JOIN proposal_decisions d ON d.proposal_id = p.id AND d.revision = r.revision
      WHERE (? IS NULL OR p.project_id = ?)
      ORDER BY r.created_at DESC, p.id DESC
    `).all(projectId, projectId);
  }

  showProposal(projectId, id) {
    const project = this.#requireProject(projectId);
    id = positiveInteger(id, 'Proposal ID');
    const rows = this.#database.prepare(`
      SELECT r.revision, r.draft, r.created_at AS createdAt, d.outcome, d.actor,
        d.reason, d.decided_at AS decidedAt
      FROM proposals p
      JOIN proposal_revisions r ON r.proposal_id = p.id
      LEFT JOIN proposal_decisions d ON d.proposal_id = p.id AND d.revision = r.revision
      WHERE p.project_id = ? AND p.id = ?
      ORDER BY r.revision
    `).all(projectId, id);
    if (!rows.length) throw new ReviewError(`Unknown proposal ${id} in ${projectId}`, 404);

    return {
      id,
      projectId,
      projectName: project.name,
      revisions: rows.map(({ revision, draft, createdAt, outcome, actor, reason, decidedAt }) => ({
        revision,
        createdAt,
        draft: JSON.parse(draft),
        decision: outcome ? { outcome, actor, reason, decidedAt } : null,
      })),
    };
  }

  #readTask(proposalId, revision) {
    const row = this.#database.prepare(`
      SELECT task FROM approved_tasks WHERE proposal_id = ? AND revision = ?
    `).get(proposalId, revision);
    return row && JSON.parse(row.task);
  }

  showTask(projectId, proposalId, revision) {
    const proposal = this.showProposal(projectId, proposalId);
    revision = positiveInteger(revision, 'Revision');
    const task = this.#readTask(proposal.id, revision);
    if (!task) throw new ReviewError('No task exported for this revision', 404);
    return task;
  }

  exportTask(projectId, proposalId, revision) {
    revision = positiveInteger(revision, 'Revision');
    return transaction(this.#database, () => {
      const proposal = this.showProposal(projectId, proposalId);
      const approved = proposal.revisions.find(entry => entry.revision === revision);
      if (approved?.decision?.outcome !== 'approved') {
        throw new ReviewError('Only an approved revision can be exported', 409);
      }
      const { title, scope, cost, evidence, requirements } = approved.draft;
      if (!requirements) {
        throw new ReviewError('This revision was approved without task requirements. Approve a proposal with constraints and an acceptance test before exporting.', 409);
      }
      const existing = this.#readTask(proposal.id, revision);
      if (existing) return existing;
      const task = {
        projectId, proposalId: proposal.id, revision, title, scope, cost, ...requirements,
        decision: approved.decision,
        evidence: evidence.map(({ source, sourceId }) => ({ source, sourceId })),
        exportedAt: new Date().toISOString(),
      };
      this.#database.prepare('INSERT INTO approved_tasks (proposal_id, revision, task) VALUES (?, ?, ?)')
        .run(proposal.id, revision, JSON.stringify(task));
      return task;
    });
  }

  #readSimulatedOutcome(proposalId, revision) {
    const row = this.#database.prepare(`
      SELECT result FROM simulated_task_outcomes WHERE proposal_id = ? AND revision = ?
    `).get(proposalId, revision);
    return row && JSON.parse(row.result);
  }

  showSimulatedOutcome(projectId, proposalId, revision) {
    const task = this.showTask(projectId, proposalId, revision);
    const outcome = this.#readSimulatedOutcome(task.proposalId, task.revision);
    if (!outcome) throw new ReviewError('No simulated outcome recorded for this task', 404);
    return { task, outcome };
  }

  recordSimulatedOutcome(projectId, proposalId, revision, input) {
    const observed = requiredText(input?.observed, 'Observed result');
    const verdict = requiredText(input?.verdict, 'Director verdict');
    const reason = requiredText(input?.reason, 'Director reason');
    if (!['keep', 'revise', 'reject'].includes(verdict)) {
      throw new ReviewError('Director verdict must be keep, revise or reject');
    }
    return transaction(this.#database, () => {
      const task = this.showTask(projectId, proposalId, revision);
      const existing = this.#readSimulatedOutcome(task.proposalId, task.revision);
      if (existing) {
        if (existing.observed !== observed || existing.verdict !== verdict || existing.reason !== reason) {
          throw new ReviewError('This task already has a different simulated outcome', 409);
        }
        return { task, outcome: existing };
      }
      const outcome = { kind: 'simulated', observed, verdict, reason, recordedAt: new Date().toISOString() };
      this.#database.prepare('INSERT INTO simulated_task_outcomes (proposal_id, revision, result) VALUES (?, ?, ?)')
        .run(task.proposalId, task.revision, JSON.stringify(outcome));
      return { task, outcome };
    });
  }

  projectReviewStatus(projectId) {
    const project = this.#requireProject(projectId);
    const proposals = this.listProposals(projectId);
    const pending = proposals.filter(proposal => !proposal.outcome).length;
    return { projectName: project.name, pending, decided: proposals.length - pending };
  }

  #findNotification(projectId, kind, key) {
    return this.#database.prepare(`
      SELECT id, project_id AS projectId, kind, event_key AS eventKey, message, queued_at AS queuedAt
      FROM notification_outbox WHERE project_id = ? AND kind = ? AND event_key = ?
    `).get(projectId, kind, key);
  }

  #insertNotification(projectId, kind, key, message, queuedAt) {
    this.#database.prepare(`
      INSERT INTO notification_outbox (project_id, kind, event_key, message, queued_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(projectId, kind, key, message, queuedAt);
    return this.#findNotification(projectId, kind, key);
  }

  queueDigest(projectId) {
    return transaction(this.#database, () => {
      const queuedAt = new Date().toISOString();
      const day = queuedAt.slice(0, 10);
      const existing = this.#findNotification(projectId, 'digest', day);
      if (existing) return existing;
      const { projectName, pending: pendingCount } = this.projectReviewStatus(projectId);
      if (!pendingCount) return null;
      const message = `${projectName} · ${day} UTC\nAwaiting review: ${pendingCount}. Open the Forward Loop inbox.`;
      return this.#insertNotification(projectId, 'digest', day, message, queuedAt);
    });
  }

  queueDecisionBlocker(projectId, proposalId, revision) {
    proposalId = positiveInteger(proposalId, 'Proposal ID');
    revision = positiveInteger(revision, 'Revision');
    return transaction(this.#database, () => {
      const proposal = this.showProposal(projectId, proposalId);
      const current = proposal.revisions.at(-1);
      if (current.revision !== revision || current.decision) {
        throw new ReviewError('Only a current revision awaiting review can be queued', 409);
      }
      const key = `${proposalId}/${revision}`;
      const existing = this.#findNotification(projectId, 'blocker', key);
      if (existing) return existing;
      const message = `${proposal.projectName} · Decision needed\n${current.draft.title}\nOpen proposal ${proposalId}, revision ${revision}, in Forward Loop.`;
      return this.#insertNotification(projectId, 'blocker', key, message, new Date().toISOString());
    });
  }

  listNotifications(projectId) {
    this.#requireProject(projectId);
    return this.#database.prepare(`
      SELECT id, project_id AS projectId, kind, event_key AS eventKey, message, queued_at AS queuedAt
      FROM notification_outbox WHERE project_id = ? ORDER BY id
    `).all(projectId);
  }

  decideProposal(projectId, id, revision, outcome, reason, input) {
    if (!['approved', 'declined', 'refined'].includes(outcome)) {
      throw new ReviewError('Decision must be approved, declined or refined');
    }
    revision = positiveInteger(revision, 'Revision');
    reason = requiredText(reason, 'Decision reason');
    return transaction(this.#database, () => {
      const proposal = this.showProposal(projectId, id);
      const current = proposal.revisions.at(-1);
      if (current.revision !== revision) throw new ReviewError(`Stale revision. Review revision ${current.revision}`, 409);
      if (current.decision) throw new ReviewError(`Revision ${revision} already has a decision`, 409);

      if (outcome === 'refined') {
        const draft = this.draftProposal(projectId, current.draft.group, input);
        this.#saveRevision(proposal.id, revision + 1, draft);
      }

      this.#database.prepare(`
        INSERT INTO proposal_decisions (proposal_id, revision, outcome, actor, reason, decided_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(proposal.id, revision, outcome, 'local-director', reason, new Date().toISOString());
      return this.showProposal(projectId, proposal.id);
    });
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
