export const alertTimeZone = 'Asia/Kolkata';

const inputFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: alertTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function minimumAlertExpiry(now = Date.now()) {
  const parts = Object.fromEntries(inputFormatter.formatToParts(new Date(now + 60_000))
    .map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function readAlertExpiry(value) {
  return Date.parse(`${value}:00+05:30`);
}

export function formatAlertDate(value, locale) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { timeZone: alertTimeZone, dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function activeAlerts(alerts, now = Date.now()) {
  return alerts.filter(({ expiresAt }) => !expiresAt || Date.parse(expiresAt) > now);
}
