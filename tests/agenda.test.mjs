import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaKey, buildAgenda } from '../agenda.js';

const task = (id, due, extra = {}) => ({ id, due, title: id, done: false, ...extra });
const ids = (rows) => rows.map((row) => row.id);

test('groups exactly seven local dates across New Year, excluding completed and other weeks', () => {
  const ref = new Date(2026, 11, 29, 23, 30);
  const agenda = buildAgenda([
    task('earlier', '2026-12-28T22:15'),
    task('start', '2026-12-29T00:00'),
    task('first-afternoon', '2026-12-29T14:00'),
    task('first-morning', '2026-12-29T08:00'),
    task('marked-done', '2026-12-29T09:00', { done: true }),
    task('last', '2027-01-04T23:59'),
    task('outside', '2027-01-05T00:00'),
    task('undated', '')
  ], ref);
  assert.deepEqual(agenda.days.map((d) => d.key), [
    '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01',
    '2027-01-02', '2027-01-03', '2027-01-04'
  ]);
  assert.deepEqual(ids(agenda.days[0].tasks), ['start', 'first-morning', 'first-afternoon']);
  assert.deepEqual(ids(agenda.days[6].tasks), ['last']);
  assert.deepEqual(ids(agenda.unscheduled), ['undated']);
});

test('week navigation uses calendar days through daylight saving and never duplicates assignments', () => {
  const ref = new Date(2027, 2, 14, 0, 30);
  const source = [task('previous', '2027-03-13T08:00'), task('next', '2027-03-21T08:00')];
  assert.equal(agendaKey(ref), '2027-03-14');
  assert.equal(buildAgenda(source, ref, -1).days.at(-1).key, '2027-03-13');
  assert.equal(buildAgenda(source, ref, 1).days[0].key, '2027-03-21');
  assert.deepEqual(ids(buildAgenda(source, ref, 0).days.flatMap((d) => d.tasks)), []);
  assert.deepEqual(ids(buildAgenda(source, ref, -1).days.flatMap((d) => d.tasks)), ['previous']);
  assert.deepEqual(ids(buildAgenda(source, ref, 1).days.flatMap((d) => d.tasks)), ['next']);
});

test('same-time agenda preserves urgent ordering and grouping never mutates records', () => {
  const source = Object.freeze([
    Object.freeze(task('normal', '2027-06-08T09:00', { priority: 'normal', seriesId: 'series', repeat: 'monthly' })),
    Object.freeze(task('urgent', '2027-06-08T09:00', { priority: 'high' })),
    Object.freeze(task('unscheduled', '', { calendarFileAt: 'old' })),
  ]);
  const agenda = buildAgenda(source, new Date(2027, 5, 8, 12));
  assert.deepEqual(ids(agenda.days[0].tasks), ['urgent', 'normal']);
  assert.equal(agenda.days[0].tasks[1].seriesId, 'series');
  assert.equal(agenda.unscheduled[0].calendarFileAt, 'old');
});
