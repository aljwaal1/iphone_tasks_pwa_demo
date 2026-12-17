import { parseLocalDateTime } from './core.js';

export function agendaKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function buildAgenda(tasks, reference = new Date(), weekOffset = 0) {
  const offset = Number.isSafeInteger(weekOffset) ? weekOffset : 0;
  const days = Array.from({ length: 7 }, (_, i) => {
    // Local noon avoids date drift around daylight-saving changes and UTC offsets.
    const date = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() + 7 * offset + i, 12);
    const key = agendaKey(date);
    return { date, key, tasks: [] };
  });
  const byDay = new Map(days.map((day) => [day.key, day]));
  const pending = tasks.filter((task) => !task.done);
  const unscheduled = [];
  for (const task of pending) {
    if (!parseLocalDateTime(task.due)) {
      unscheduled.push(task);
    } else {
      byDay.get(task.due.slice(0, 10))?.tasks.push(task);
    }
  }
  const rank = (task) => task.priority === 'high' ? 0 : task.priority === 'medium' ? 1 : 2;
  const secondary = (a, b) => rank(a) - rank(b) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  for (const day of days) day.tasks.sort((a, b) => a.due.localeCompare(b.due) || secondary(a, b));
  unscheduled.sort(secondary);
  return { days, unscheduled };
}
