'use strict';

import {
  CALENDAR_EXPORT_CACHE,
  CALENDAR_RETURN_FLAG,
  MAX_FILE_BYTES,
  MAX_IMPORT_TASKS,
  RECOVERY_KEY,
  STORAGE_KEY,
  el,
  isStandalone,
  loadTasks,
  normalizeTaskList,
  nowIso,
  readJson,
  saveTasks,
  sourceTaskArray,
  state,
  taskFingerprint,
  toast
} from './app-state.js';
import { buildCalendar, SCHEMA_VERSION } from './core.js';
import { closeInfoDialog, closeMenu, openInfoDialog, render } from './app-ui.js';

function safeFilePart(value) {
  return String(value || 'iphone-task')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'iphone-task';
}

async function shareFile(file, { title = file.name, text = '' } = {}) {
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title, text });
      return 'shared';
    }
  } catch (error) {
    if (error?.name === 'AbortError') return 'cancelled';
    console.warn('Share failed', error);
  }
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
  return 'downloaded';
}

async function createCalendarRoute(content, name) {
  if (!('caches' in window) || !('serviceWorker' in navigator)) return null;
  if (!navigator.serviceWorker.controller) return null;
  const cache = await caches.open(CALENDAR_EXPORT_CACHE);
  const old = await cache.keys();
  await Promise.all(old.map((request) => cache.delete(request)));
  const token = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const url = new URL(`./calendar-export-${token}.ics`, location.href);
  await cache.put(url.href, new Response(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${safeFilePart(name)}.ics"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  }));
  return url.href;
}

function markCalendarFileCreated(tasks) {
  const timestamp = nowIso();
  tasks.forEach((task) => {
    task.calendarFileAt = timestamp;
    task.calendarFingerprint = taskFingerprint(task);
  });
  saveTasks();
  render();
}

export function showCalendarHelp() {
  closeMenu({ restore: false });
  openInfoDialog('إكمال إضافة الموعد', `
    <ol>
      <li>إذا ظهرت معاينة التقويم اضغط <strong>إضافة</strong> أو <strong>إضافة الكل</strong>.</li>
      <li>إذا نُزّل الملف، افتحه من سهم التنزيلات في Safari ثم وافق على إضافته.</li>
      <li>افتح الحدث داخل التقويم وتأكد أن خانة <strong>تنبيه</strong> ليست «بلا».</li>
      <li>فعّل إشعارات وأصوات تطبيق التقويم من إعدادات الآيفون.</li>
    </ol>
    <p><strong>مهم:</strong> إنشاء الملف لا يعني أن الحدث أضيف تلقائيًا؛ iOS يطلب موافقتك.</p>
  `);
}

async function exportCalendarTasks(tasks, name, button) {
  if (!tasks.length) {
    toast('لا توجد مهام حالية بموعد');
    return;
  }
  button?.setAttribute('disabled', '');
  toast('جاري تجهيز ملف التقويم…');
  const content = buildCalendar(tasks, name);
  try {
    const route = await createCalendarRoute(content, name);
    if (route) {
      markCalendarFileCreated(tasks);
      sessionStorage.setItem(CALENDAR_RETURN_FLAG, '1');
      location.assign(route);
      return;
    }
    const file = new File([content], `${safeFilePart(name)}.ics`, { type: 'text/calendar;charset=utf-8' });
    const result = await shareFile(file, { title: name, text: 'افتح ملف التقويم ثم وافق على إضافته.' });
    if (result !== 'cancelled') {
      markCalendarFileCreated(tasks);
      showCalendarHelp();
    }
  } catch (error) {
    console.error('Calendar export failed', error);
    toast('تعذر إنشاء ملف التقويم');
  } finally {
    button?.removeAttribute('disabled');
  }
}

export function exportTaskCalendar(id, button) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task?.due) {
    toast('هذه المهمة لا تحتوي على موعد');
    return;
  }
  exportCalendarTasks([task], task.title, button);
}

export function exportAllToCalendar(button) {
  const tasks = state.tasks.filter((task) => !task.done && task.due);
  exportCalendarTasks(tasks, 'مهامي اليومية', button);
  closeMenu({ restore: false });
}

export async function exportBackup() {
  const payload = {
    format: 'iphone-tasks-backup',
    version: SCHEMA_VERSION,
    exportedAt: nowIso(),
    settings: state.settings,
    tasks: state.tasks
  };
  const file = new File(
    [JSON.stringify(payload, null, 2)],
    `iphone-tasks-backup-${new Date().toISOString().slice(0, 10)}.json`,
    { type: 'application/json' }
  );
  await shareFile(file, { title: 'نسخة احتياطية لمهامي' });
  closeMenu();
  toast('تم تجهيز النسخة الاحتياطية');
}

function applyImportedTasks(imported, mode) {
  if (mode === 'replace') {
    try {
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({ createdAt: nowIso(), tasks: state.tasks }));
    } catch (_) {
      // Recovery is best-effort.
    }
    state.tasks = imported;
  } else {
    state.tasks = [...state.tasks, ...imported];
  }
  saveTasks();
  render();
  closeInfoDialog();
  toast(mode === 'replace' ? 'تم استبدال البيانات' : 'تم دمج النسخة مع المهام الحالية');
}

export async function restoreBackupFile(file) {
  if (!file || file.size > MAX_FILE_BYTES) {
    toast('حجم الملف غير مناسب');
    return;
  }
  try {
    const parsed = JSON.parse(await file.text());
    const source = sourceTaskArray(parsed);
    if (!source || source.length > MAX_IMPORT_TASKS) throw new Error('invalid backup');
    const imported = normalizeTaskList(source, { regenerateIds: true });
    if (!imported.length && source.length) throw new Error('invalid tasks');
    openInfoDialog('استعادة نسخة احتياطية', `
      <p>تم العثور على <strong>${imported.length}</strong> مهمة. اختر طريقة الاستعادة:</p>
      <div class="dialog-actions">
        <button id="mergeBackupButton" type="button">دمج مع المهام الحالية</button>
        <button id="replaceBackupButton" type="button" class="danger-button">استبدال جميع البيانات</button>
        <button id="cancelBackupButton" type="button">إلغاء</button>
      </div>
    `, () => {
      el('mergeBackupButton').addEventListener('click', () => applyImportedTasks(imported, 'merge'));
      el('replaceBackupButton').addEventListener('click', () => applyImportedTasks(imported, 'replace'));
      el('cancelBackupButton').addEventListener('click', closeInfoDialog);
    });
  } catch (error) {
    console.warn('Invalid backup', error);
    toast('ملف النسخة الاحتياطية غير صالح');
  } finally {
    el('restoreFileInput').value = '';
  }
}

export function restoreRecoverySnapshot() {
  const recovery = readJson(RECOVERY_KEY, null);
  const source = sourceTaskArray(recovery);
  if (!source) {
    toast('لا توجد نسخة استرداد محفوظة');
    closeMenu();
    return;
  }
  const restored = normalizeTaskList(source);
  openInfoDialog('استعادة النسخة السابقة', `
    <p>سيتم استبدال البيانات الحالية بنسخة محفوظة قبل آخر عملية استبدال، وتحتوي على <strong>${restored.length}</strong> مهمة.</p>
    <div class="dialog-actions">
      <button id="confirmRecoveryButton" type="button" class="danger-button">استعادة الآن</button>
      <button id="cancelRecoveryButton" type="button">إلغاء</button>
    </div>
  `, () => {
    el('confirmRecoveryButton').addEventListener('click', () => {
      state.tasks = restored;
      saveTasks();
      render();
      closeInfoDialog();
      toast('تمت استعادة النسخة السابقة');
    });
    el('cancelRecoveryButton').addEventListener('click', closeInfoDialog);
  });
  closeMenu({ restore: false });
}

export function showInstallHelp() {
  closeMenu({ restore: false });
  if (isStandalone()) {
    openInfoDialog('التطبيق مثبت', '<p><strong>التطبيق يعمل من الشاشة الرئيسية.</strong></p><p>البيانات محفوظة محليًا ويمكنك استخدامه دون إنترنت.</p>');
    return;
  }
  if (state.deferredInstallPrompt) {
    openInfoDialog('تثبيت التطبيق', '<div class="dialog-actions"><button id="nativeInstallButton" type="button">تثبيت الآن</button></div>', () => {
      el('nativeInstallButton').addEventListener('click', async () => {
        await state.deferredInstallPrompt.prompt();
        state.deferredInstallPrompt = null;
        closeInfoDialog();
      });
    });
    return;
  }
  openInfoDialog('تثبيت على الآيفون', `
    <ol><li>افتح الصفحة في <strong>Safari</strong>.</li><li>اضغط زر المشاركة.</li><li>اختر <strong>إضافة إلى الشاشة الرئيسية</strong>.</li><li>اضغط إضافة.</li></ol>
  `);
}

export function updateConnectionBadge() {
  const badge = el('connectionBadge');
  badge.textContent = navigator.onLine ? 'متصل' : 'دون إنترنت';
  badge.classList.toggle('offline', !navigator.onLine);
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    registration.update().catch(() => {});
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      location.reload();
    });
  } catch (error) {
    console.error('Service worker registration failed', error);
  }
}

export function installServiceEventHandlers() {
  window.addEventListener('calendar-task-request', (event) => exportTaskCalendar(event.detail.id, event.detail.button));
  window.addEventListener('online', updateConnectionBadge);
  window.addEventListener('offline', updateConnectionBadge);
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      state.tasks = loadTasks();
      render();
    }
  });
}
