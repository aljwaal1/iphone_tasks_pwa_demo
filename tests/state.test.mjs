import test from 'node:test';
import assert from 'node:assert/strict';

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { getElementById: () => null, querySelectorAll: () => [] }
});
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { dispatchEvent: () => {}, addEventListener: () => {} }
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} }
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { userAgent: '', platform: '', maxTouchPoints: 0 }
});
Object.defineProperty(globalThis, 'matchMedia', {
  configurable: true,
  value: () => ({ matches: false })
});
Object.defineProperty(globalThis, 'CustomEvent', {
  configurable: true,
  value: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options?.detail; } }
});

const { normalizeTaskList } = await import('../app-state.js');

test('import regeneration remaps recurring series relationships', () => {
  const imported = normalizeTaskList([
    { id: 'series-1', title: 'متكررة', due: '2026-07-31T08:00', repeat: 'monthly', seriesId: 'series-1' },
    { id: 'done-1', title: 'نسخة مكتملة', done: true, occurrenceOf: 'series-1' }
  ], { regenerateIds: true });
  const current = imported.find((task) => task.repeat === 'monthly');
  const completed = imported.find((task) => task.done);
  assert.notEqual(current.id, 'series-1');
  assert.equal(current.seriesId, current.id);
  assert.equal(completed.occurrenceOf, current.id);
});

test('upcoming week includes today and 6 more local dates across a year boundary', async () => {
  const { taskMatchesFilter, state } = await import('../app-state.js');
  const now = new Date(2026, 11, 29, 23, 30);
  const original = state.filter;
  state.filter = 'week';
  try {
    assert.equal(taskMatchesFilter({ due: '2026-12-28T23:59' }, now), false);
    assert.equal(taskMatchesFilter({ due: '2026-12-29T00:00' }, now), true);
    assert.equal(taskMatchesFilter({ due: '2027-01-04T23:59' }, now), true);
    assert.equal(taskMatchesFilter({ due: '2027-01-05T00:00' }, now), false);
    assert.equal(taskMatchesFilter({ due: '' }, now), false);
  } finally {
    state.filter = original;
  }
});

test('offline search folds Arabic spellings, diacritics and Arabic/Persian digits across fields', async () => {
  const {matchesSearch,state}=await import('../app-state.js');
  const task={title:'مُراجَعَة إقفال الربع ٤',note:'نسخة التَّقرير ۱۲',category:'المحاسبة'};
  const previous=state.search;
  try {
    for(const query of ['اقفال 4','التقرير 12','محاسبة اقفال','۱۲ ابحث','إقفال، محاسبة','   ']){
      state.search=query;
      assert.equal(matchesSearch(task),query!=='۱۲ ابحث',query);
    }
  } finally {state.search=previous;}
});
