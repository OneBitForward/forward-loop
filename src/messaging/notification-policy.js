function minutes(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error('Quiet hours must use HH:MM in 24-hour time');
  }
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function duringQuietHours({ timeZone, start, end }, now) {
  if (typeof timeZone !== 'string' || !timeZone) throw new Error('A quiet-hours time zone is required');
  const startMinute = minutes(start);
  const endMinute = minutes(end);
  if (startMinute === endMinute) throw new Error('Quiet hours must have different start and end times');
  const localClock = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now);
  const minute = minutes(localClock);
  if (startMinute < endMinute) return minute >= startMinute && minute < endMinute;
  return minute >= startMinute || minute < endMinute;
}

export function readyNotifications(store, projectId, policy, now = new Date()) {
  const quiet = duringQuietHours(policy, now);
  const day = now.toISOString().slice(0, 10);
  const pendingRevisions = new Set(store.listProposals(projectId)
    .filter(proposal => !proposal.outcome)
    .map(({ id, revision }) => `${id}/${revision}`));

  return store.listNotifications(projectId).filter(notification => {
    if (quiet) return false;
    if (notification.kind === 'digest') return notification.eventKey === day && pendingRevisions.size > 0;
    return notification.kind === 'blocker' && pendingRevisions.has(notification.eventKey);
  });
}
