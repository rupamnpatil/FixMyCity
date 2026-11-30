/**
 * Computes human-readable age and SLA urgency tone for a grievance ticket.
 */
export function getTicketAge(createdAt, status, t) {
  if (!createdAt) return { label: '', tone: 'normal' };
  const diffMs = Math.max(0, Date.now() - new Date(createdAt).getTime());
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(hours / 24);

  const isClosed = status === 'resolved' || status === 'rejected';

  let label = t('age.now');
  if (days >= 1) {
    label = t(isClosed ? 'age.days' : days >= 3 ? 'age.overdue' : 'age.pending', { count: days });
  } else if (hours >= 1) {
    label = t('age.hours', { count: hours });
  } else if (mins >= 1) {
    label = t('age.minutes', { count: mins });
  }

  let tone = 'normal';
  if (!isClosed) {
    if (hours >= 72) tone = 'overdue';
    else if (hours >= 24) tone = 'warning';
  }

  return { label, tone };
}
