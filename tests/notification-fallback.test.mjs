import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { formatDue, state } from '../app-state.js';
import { checkDueReminders, exportTaskCalendar } from '../app-services.js';
import { toLocalInputValue } from '../core.js';

function fakeBrowser() {
  const shareCalls = [];
  Object.defineProperties(globalThis, {
    window: {
      configurable: true,
      value: { caches: {}, Notification: class {}, isSecureContext: true, dispatchEvent() {} }
    },
    navigator: {
      configurable: true,
      value: {
        userAgent: 'iPhone test',
        standalone: true,
        serviceWorker: { controller: null, ready: new Promise(() => {}) },
        canShare: () => true,
        share: async (fileInfo) => {
          shareCalls.push(await fileInfo.files[0].text());
          throw new DOMException('test cancellation', 'AbortError');
        }
      }
    },
    Notification: { configurable: true, value: { permission: 'default' } },
    document: { configurable: true, value: { getElementById: () => null } },
    matchMedia: { configurable: true, value: () => ({ matches: true }) },
    localStorage: { configurable: true, value: { getItem: () => null, setItem() {} } }
  });
  return shareCalls;
}

test('free iCalendar export can open the local share flow without a controlling service worker', async () => {
  const shareCalls = fakeBrowser();
  const task = {
    id: 'local-test', title: 'دفتر ١',
    due: '2032-01-31T08:30', remindBefore: 15,
    createdAt: '2032-01-01T00:00:00.000Z', calendarFileAt: null
  };
  state.tasks = [task];
  try {
    exportTaskCalendar(task.id);
    for (let i = 0; i < 10 && !shareCalls.length; i++) await wait(10);
    assert.equal(shareCalls.length, 1);
    assert.match(shareCalls[0], /SUMMARY:دفتر ١/);
    assert.match(shareCalls[0], /TRIGGER;VALUE=DURATION;RELATED=START:-PT15M/);
    assert.equal(task.calendarFileAt, null, 'cancellation must not mark a file created');
  } finally {
    state.tasks = [];
  }
});

test('generated Arabic reminder date uses Western digits', () => {
  const rendered = formatDue('2032-01-31T08:30');
  assert.match(rendered, /31/);
  assert.match(rendered, /30/);
  assert.doesNotMatch(rendered, /[٠-٩۰-۹]/);
});


test('local reminders stay quiet while hidden and notify only once for an awake task', async () => {
  fakeBrowser();
  const shown = [];
  document.visibilityState = 'hidden';
  Notification.permission = 'granted';
  const registration = {
    active: {},
    showNotification: async (...args) => { shown.push(args); }
  };
  navigator.serviceWorker = {
    controller: {},
    ready: Promise.resolve(registration),
    getRegistration: async () => registration
  };
  state.settings.localNotifications = true;
  const task = { id: 'local-due', title: 'موعد محلي', due: toLocalInputValue(new Date()), remindBefore: 0 };
  state.tasks = [task];
  try {
    checkDueReminders();
    await wait(5);
    assert.equal(shown.length, 0);
    assert.equal(task.lastNotifiedKey, undefined);
    document.visibilityState = 'visible';
    checkDueReminders();
    checkDueReminders();
    await wait(5);
    checkDueReminders();
    await wait(5);
    assert.equal(shown.length, 1);
    assert.equal(shown[0][0], 'موعد محلي');
    assert.ok(task.lastNotifiedKey);
  } finally {
    state.settings.localNotifications = false;
    state.tasks = [];
  }
});
