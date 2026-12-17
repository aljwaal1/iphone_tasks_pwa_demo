import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { advanceRepeatToFuture, nextRepeatDue } from '../core.js';
test('a restored daily series older than 5000 cycles catches up to its next scheduled day',()=>{
  const ref=new Date(2026,11,17,10);
  assert.equal(advanceRepeatToFuture('1970-01-01T09:00','daily',1,ref),'2026-12-18T09:00');
  assert.equal(advanceRepeatToFuture('1970-01-01T09:00','weekly',1,ref),'2026-12-24T09:00');
  assert.equal(advanceRepeatToFuture('1970-01-31T09:00','monthly',31,new Date(2026,1,14,10)),'2026-02-28T09:00');
});
test('a missing local time does not silently move subsequent daily, weekly or monthly tasks',()=>{
  const imports = new URL('../core.js', import.meta.url).href;
  const output=execFileSync(process.execPath,['--input-type=module','-e',`
    import {nextRepeatDue,advanceRepeatToFuture} from '${imports}';
    console.log(JSON.stringify([
     nextRepeatDue('2026-03-07T02:30','daily'),
     nextRepeatDue('2026-03-01T02:30','weekly'),
     nextRepeatDue('2026-02-08T02:30','monthly',8),
     advanceRepeatToFuture('2026-03-01T02:30','daily',1,new Date(2026,2,8,10)),
     advanceRepeatToFuture('2026-10-31T01:30','daily',31,new Date(2026,10,1,3))
    ]));
  `],{encoding:'utf8',env:{...process.env,TZ:'America/New_York'}});
  assert.deepEqual(JSON.parse(output),['2026-03-09T02:30','2026-03-15T02:30','2026-04-08T02:30','2026-03-09T02:30','2026-11-02T01:30']);
});
test('a recurring task cannot be rescheduled beyond the supported date range',()=>{
  assert.equal(nextRepeatDue('9999-12-31T09:00','daily'),'');
  assert.equal(advanceRepeatToFuture('9999-11-30T09:00','monthly',30,new Date(9999,11,31,10)),'');
});
