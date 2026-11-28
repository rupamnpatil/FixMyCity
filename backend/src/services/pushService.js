const User = require('../models/User');

const STATUS_LABELS = {
  submitted: 'Submitted',
  assigned: 'Assigned to Ward Team',
  in_progress: 'Repair In Progress',
  resolved: 'Resolved',
  rejected: 'Closed / Rejected',
};

const isExpoToken = (token) =>
  typeof token === 'string' &&
  (token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken['));

/**
 * Send a push notification via Expo Push API. Non-throwing so ticket transitions never fail.
 */
const sendExpoPushNotification = async ({ to, title, body, data = {} }) => {
  if (process.env.NODE_ENV === 'test' || !isExpoToken(to)) {
    return { sent: false, skipped: true };
  }

  try {
    const response = await fetch('https://exp.push.host/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to,
        sound: 'default',
        title,
        body,
        data,
      }),
    });
    const json = await response.json().catch(() => ({}));
    return { sent: response.ok, response: json };
  } catch (err) {
    console.warn('⚠️ Expo push notification error:', err.message);
    return { sent: false, error: err.message };
  }
};

/**
 * Notify a citizen via push notification when an officer updates their report status.
 */
const notifyReporterStatusChange = async ({ reporterId, reportId, category, status, note }) => {
  if (!reporterId) return;
  try {
    const user = await User.findById(reporterId).select('fcmToken');
    if (!user?.fcmToken) return;

    const statusLabel = STATUS_LABELS[status] || status;
    const issueLabel = String(category || 'civic').replace('_', ' ');
    const noteSnippet = note ? ` — ${String(note).slice(0, 90)}` : '';

    await sendExpoPushNotification({
      to: user.fcmToken,
      title: `Ticket Update: ${statusLabel}`,
      body: `Your ${issueLabel} report is now ${statusLabel}${noteSnippet}`,
      data: { reportId: String(reportId), status },
    });
  } catch (err) {
    console.warn('⚠️ notifyReporterStatusChange skipped:', err.message);
  }
};

module.exports = {
  sendExpoPushNotification,
  notifyReporterStatusChange,
  isExpoToken,
};
