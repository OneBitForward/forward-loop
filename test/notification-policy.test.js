import assert from 'node:assert/strict';
import test from 'node:test';
import { duringQuietHours, readyNotifications } from '../src/messaging/notification-policy.js';

const policy = { timeZone: 'Europe/Bucharest', start: '22:00', end: '08:00' };

test('quiet hours straddle midnight and observe daylight saving time', () => {
  for (const [timestamp, expected] of [
    ['2026-01-11T19:59:00Z', false],
    ['2026-01-11T20:00:00Z', true],
    ['2026-01-12T05:59:00Z', true],
    ['2026-01-12T06:00:00Z', false],
    ['2026-07-12T04:59:00Z', true],
    ['2026-07-12T05:00:00Z', false],
  ]) assert.equal(duringQuietHours(policy, new Date(timestamp)), expected, timestamp);
  assert.throws(() => duringQuietHours({ ...policy, end: '24:00' }, new Date()), /HH:MM/);
  assert.throws(() => duringQuietHours({ ...policy, timeZone: 'invalid' }, new Date()), /time zone/i);
});

test('readiness excludes old digests and superseded or decided blockers', () => {
  const digest = { kind: 'digest', eventKey: '2026-01-12' };
  const blocker = { kind: 'blocker', eventKey: '1/2' };
  const store = {
    listProposals(project) {
      assert.equal(project, 'reminders');
      return [{ id: 1, revision: 2, outcome: null }, { id: 2, revision: 1, outcome: 'approved' }];
    },
    listNotifications(project) {
      assert.equal(project, 'reminders');
      return [
        digest, blocker,
        { kind: 'digest', eventKey: '2026-01-11' },
        { kind: 'blocker', eventKey: '1/1' },
        { kind: 'blocker', eventKey: '2/1' },
      ];
    },
  };
  assert.deepEqual(readyNotifications(store, 'reminders', policy, new Date('2026-01-12T07:00:00Z')), [digest, blocker]);
  assert.deepEqual(readyNotifications(store, 'reminders', policy, new Date('2026-01-12T05:00:00Z')), []);
});
