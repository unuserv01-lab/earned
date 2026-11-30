// Snapshot replay + leakage — blueprint §5.3 / §14. The leakage test is
// mandatory: a description edit AFTER the cutoff must not appear anywhere
// in the snapshot.
import { describe, expect, it } from 'vitest';
import { snapshot, type SnapshotIssue } from '../src/core/backtest/snapshot';

const T = '2026-11-20T12:00:00.000Z';

function fixture(): SnapshotIssue {
  return {
    key: 'TEST-42',
    fields: {
      summary: 'Login page crashes on submit',
      description: 'current description after a pre-cutoff edit',
      status: 'Done',
      resolution: 'Fixed',
      'Story point estimate': 8,
      customfield_10016: 8,
      assignee: 'rival',
      created: '2026-11-01T09:00:00.000Z',
      updated: '2026-11-25T09:00:00.000Z',
      labels: ['login'],
    },
    changelog: [
      // Pre-cutoff edit: stays as-is (current value is the post-edit value).
      { field: 'description', fromString: 'original description', toString: 'current description after a pre-cutoff edit', created: '2026-11-10T10:00:00.000Z' },
      // Post-cutoff description edit: the leak. Must revert to the pre-edit text.
      { field: 'description', fromString: 'current description after a pre-cutoff edit', toString: 'SECRET post-cutoff rewrite', created: '2026-11-22T10:00:00.000Z' },
      // Post-cutoff status change (status is dropped anyway).
      { field: 'status', fromString: 'In Progress', toString: 'Done', created: '2026-11-23T10:00:00.000Z' },
      // Post-cutoff estimate set from empty (revert deletes; field is dropped anyway).
      { field: 'Story point estimate', fromString: null, toString: '8', created: '2026-11-21T10:00:00.000Z' },
      // Post-cutoff assignee added from empty (revert deletes).
      { field: 'assignee', fromString: null, toString: 'rival', created: '2026-11-24T10:00:00.000Z' },
    ],
    comments: [
      { id: 'c1', body: 'before the cutoff', created: '2026-11-15T10:00:00.000Z' },
      { id: 'c2', body: 'SECRET after the cutoff', created: '2026-11-21T10:00:00.000Z' },
    ],
    attachments: [
      { id: 'a1', filename: 'before.png', created: '2026-11-15T10:00:00.000Z' },
      { id: 'a2', filename: 'SECRET-after.png', created: '2026-11-21T10:00:00.000Z' },
    ],
    estimateFieldIds: ['customfield_10016'],
  };
}

describe('snapshot', () => {
  it('reverts a post-cutoff description edit (leakage test)', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect(out.fields.description).toBe('current description after a pre-cutoff edit');
    expect(JSON.stringify(out)).not.toContain('SECRET');
  });
  it('drops status, resolution and estimate fields', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect('status' in out.fields).toBe(false);
    expect('resolution' in out.fields).toBe(false);
    expect('Story point estimate' in out.fields).toBe(false);
    expect('customfield_10016' in out.fields).toBe(false);
  });
  it('deletes fields added after the cutoff (fromString null)', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect('assignee' in out.fields).toBe(false);
  });
  it('keeps pre-cutoff values and the issue key', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect(out.key).toBe('TEST-42');
    expect(out.fields.summary).toBe('Login page crashes on submit');
    expect(out.fields.labels).toEqual(['login']);
    expect(out.fields.created).toBe('2026-11-01T09:00:00.000Z');
  });
  it('filters comments and attachments to the cutoff', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect(out.comments).toEqual([{ id: 'c1', body: 'before the cutoff', created: '2026-11-15T10:00:00.000Z' }]);
    expect(out.attachments).toEqual([{ id: 'a1', filename: 'before.png', created: '2026-11-15T10:00:00.000Z' }]);
  });
  it('drops the changelog itself from the output', () => {
    const out = snapshot(fixture(), T) as Record<string, unknown>;
    expect('changelog' in out).toBe(false);
  });
  it('neutralises updated when it is after the cutoff', () => {
    const out = snapshot(fixture(), T) as SnapshotIssue;
    expect(out.fields.updated).toBe(T);
  });
  it('neutralises updated to the canonical cutoff form (non-canonical t)', () => {
    const out = snapshot(fixture(), '2026-11-20T19:00:00+07:00') as SnapshotIssue;
    expect(out.fields.updated).toBe('2026-11-20T12:00:00.000Z');
  });
  it('throws on a comment with a missing or invalid created date (fail-closed)', () => {
    const noCreated = fixture();
    noCreated.comments = [{ id: 'c9', body: 'no timestamp' }];
    expect(() => snapshot(noCreated, T)).toThrow(/created/);
    const badCreated = fixture();
    badCreated.attachments = [{ id: 'a9', filename: 'bad.png', created: 'junk' }];
    expect(() => snapshot(badCreated, T)).toThrow(/created/);
  });
  it('is independent of changelog order (property test)', () => {
    const a = fixture();
    const b = fixture();
    b.changelog = [...(b.changelog ?? [])].reverse();
    expect(snapshot(a, T)).toEqual(snapshot(b, T));
  });
  it('does not mutate its input', () => {
    const input = fixture();
    const before = JSON.stringify(input);
    snapshot(input, T);
    expect(JSON.stringify(input)).toBe(before);
  });
  it('rejects invalid inputs', () => {
    expect(() => snapshot(null, T)).toThrow();
    expect(() => snapshot({ fields: {} }, T)).toThrow(/key/);
    expect(() => snapshot({ key: 'X' }, T)).toThrow(/fields/);
    expect(() => snapshot(fixture(), 'not-a-date')).toThrow();
    expect(() => snapshot({ ...fixture(), fields: { ...fixture().fields, created: '2026-11-21T00:00:00.000Z' } }, T)).toThrow(/created after/);
    const badLog = fixture();
    badLog.changelog = [{ field: 'summary', fromString: 'a', toString: 'b', created: 'junk' }];
    expect(() => snapshot(badLog, T)).toThrow(/invalid created/);
  });
});
