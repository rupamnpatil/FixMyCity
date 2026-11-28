const Notification = require('../models/Notification');
const User = require('../models/User');
const { sendExpoPushNotification } = require('./pushService');
const { sendStatusUpdateEmail } = require('./emailService');

const STATUS_LABELS = {
  submitted: 'Submitted',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  rejected: 'Closed / Rejected',
};

const createAndEmitNotification = async ({
  io,
  userId,
  type,
  title,
  message,
  reportId = null,
  link = '',
}) => {
  if (!userId) return null;
  const doc = await Notification.create({
    userId,
    type,
    title: String(title).slice(0, 140),
    message: String(message).slice(0, 400),
    reportId,
    link,
  });

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', doc);
  }
  return doc;
};

/**
 * Notify citizen when their report status changes:
 * 1) Persistent Notification record + real-time Socket.IO event
 * 2) Real Email notification (when Resend/SMTP configured)
 * 3) Expo Push notification (when an Expo push token is registered)
 */
const notifyReportStatusUpdated = async ({ io, report, note = '' }) => {
  if (!report?.reporterId || process.env.NODE_ENV === 'test') return;
  try {
    const reporterId = report.reporterId._id || report.reporterId;
    const citizen = await User.findById(reporterId).select('name email isEmailVerified fcmToken');
    if (!citizen) return;

    const statusLabel = STATUS_LABELS[report.status] || report.status;
    const issueLabel = String(report.category || 'civic').replace(/_/g, ' ');
    const title = `Report ${statusLabel}: ${issueLabel}`;
    const message = note
      ? `Status changed to ${statusLabel} — ${String(note).slice(0, 140)}`
      : `Your ${issueLabel} report is now ${statusLabel}.`;

    await createAndEmitNotification({
      io,
      userId: citizen._id,
      type: 'report_status',
      title,
      message,
      reportId: report._id,
      link: `/app/ticket/${report._id}`,
    });

    if (citizen.email && citizen.isEmailVerified) {
      await sendStatusUpdateEmail({
        to: citizen.email,
        name: citizen.name,
        reportId: report._id,
        category: report.category,
        status: report.status,
        note,
        address: report.address,
        resolvedPhotoUrl: report.status === 'resolved' ? report.resolvedPhotoUrl : '',
      });
    }

    if (citizen.fcmToken) {
      await sendExpoPushNotification({
        to: citizen.fcmToken,
        title,
        body: message,
        data: { reportId: String(report._id), status: report.status },
      });
    }
  } catch (err) {
    console.warn('⚠️ notifyReportStatusUpdated skipped:', err.message);
  }
};

/**
 * Notify Ward Officers (or Super Admins if unassigned) when a new report enters their queue.
 */
const notifyOfficersNewReport = async ({ io, report, authority = null }) => {
  if (!report || process.env.NODE_ENV === 'test') return;
  try {
    const query = authority?._id
      ? { role: 'admin', isSuspended: { $ne: true }, authorityId: authority._id }
      : { role: 'admin', isSuspended: { $ne: true }, authorityId: null };

    const officers = await User.find(query).select('_id').limit(25).lean();
    if (officers.length === 0) return;

    const issueLabel = String(report.category || 'civic').replace(/_/g, ' ');
    const title = authority?.name
      ? `New ${issueLabel} in ${authority.name}`
      : `New unassigned ${issueLabel} report`;
    const message = `${String(report.description || '').slice(0, 140)}${
      report.address ? ` (${report.address})` : ''
    }`;

    await Promise.all(
      officers.map((officer) =>
        createAndEmitNotification({
          io,
          userId: officer._id,
          type: 'ward_new_report',
          title,
          message,
          reportId: report._id,
          link: `/admin?ticket=${report._id}`,
        })
      )
    );
  } catch (err) {
    console.warn('⚠️ notifyOfficersNewReport skipped:', err.message);
  }
};

module.exports = {
  createAndEmitNotification,
  notifyReportStatusUpdated,
  notifyOfficersNewReport,
};
