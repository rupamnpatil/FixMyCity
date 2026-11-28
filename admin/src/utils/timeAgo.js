/**
 * Computes human-readable age and SLA urgency tone for a grievance ticket.
 */
export function getTicketAge(createdAt, status) {
  if (!createdAt) return { label: '', tone: 'normal' };
  const diffMs = Math.max(0, Date.now() - new Date(createdAt).getTime());
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(hours / 24);

  const isClosed = status === 'resolved' || status === 'rejected';

  let label = 'Just now';
  if (days >= 1) {
    label = isClosed ? `${days}d` : days >= 3 ? `${days}d overdue` : `${days}d pending`;
  } else if (hours >= 1) {
    label = `${hours}h ago`;
  } else if (mins >= 1) {
    label = `${mins}m ago`;
  }

  let tone = 'normal';
  if (!isClosed) {
    if (hours >= 72) tone = 'overdue';
    else if (hours >= 24) tone = 'warning';
  }

  return { label, tone };
}
