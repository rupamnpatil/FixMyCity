const Notification = require('../models/Notification');
const User = require('../models/User');
const Jurisdiction = require('../models/Jurisdiction');
const { sendExpoPushNotification } = require('./pushService');
const { sendStatusUpdateEmail } = require('./emailService');

const STATUS_LABELS = {
  submitted: 'Submitted',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  rejected: 'Closed / Rejected',
};

const notificationView = (notice) => {
  const { _id, type, title, message, reportId, link, read, createdAt } = notice;
  const summary = { _id, type, read, createdAt };
  if (type === 'announcement') return { ...summary, title, message, link };
  if (type === 'corporator_report') {
    return { ...summary, title: 'New ward report', message: 'A civic report was received in your assigned ward.', link: '' };
  }
  if (type === 'ward_new_report') {
    return { ...summary, title: 'New civic report', message: 'Sign in to review the report in your staff queue.',
      reportId, link: reportId ? `/admin?ticket=${reportId}` : '' };
  }
  if (type === 'officer_appreciation') {
    return { ...summary, title: 'Thank you for resolving this report on time',
      message: 'Repair evidence arrived within 72 hours.', reportId, link: reportId ? `/admin?ticket=${reportId}` : '' };
  }
  const status = Object.values(STATUS_LABELS).find((label) => title === `Report ${label}` || title?.startsWith(`Report ${label}:`));
  return { ...summary, title: status ? `Report ${status}` : 'Report update',
    message: 'Sign in to view the latest report status.', reportId, link: reportId ? `/app/ticket/${reportId}` : '' };
};

const createAndEmitNotification = async ({
  io,
  userId,
  type,
  title,
  message,
  reportId = null,
  reportCategory,
  link = '',
}) => {
  if (!userId) return null;
  const doc = await Notification.create({
    userId,
    type,
    title: String(title).slice(0, 140),
    message: String(message).slice(0, 400),
    reportId,
    reportCategory,
    link,
  });

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', notificationView(doc));
  }
  return doc;
};

/**
 * Notify citizen when their report status changes:
 * 1) Persistent Notification record + real-time Socket.IO event
 * 2) Real Email notification (when Resend/SMTP configured)
 * 3) Expo Push notification (when an Expo push token is registered)
 */
const notifyReportStatusUpdated = async ({ io, report }) => {
  if (!report?.reporterId || process.env.NODE_ENV === 'test') return;
  try {
    const reporterId = report.reporterId._id || report.reporterId;
    const citizen = await User.findById(reporterId).select('email isEmailVerified fcmToken');
    if (!citizen) return;

    const statusLabel = STATUS_LABELS[report.status] || report.status;
    const title = `Report ${statusLabel}`;
    const message = 'Sign in to view the latest report status.';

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
        reportId: report._id,
        status: report.status,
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
 * Notify the department officers, or Super Admins when the queue is unstaffed or unassigned.
 */
const notifyOfficersNewReport = async ({ io, report, authority = null, wardId = authority?.wardId || authority?._id }) => {
  if (!report || process.env.NODE_ENV === 'test') return;
  try {
    const activeAdmins = { role: 'admin', isSuspended: { $ne: true }, $or: [
      { reportCategories: null }, { reportCategories: report.category }, { isAreaOfficial: true },
    ] };
    let officers = authority?._id ? await User.find({ ...activeAdmins, authorityId: authority._id }).select('_id').lean() : [];
    if (!officers.length && report.municipalityId) {
      const area = await Jurisdiction.findById(report.municipalityId).select('ancestorIds').lean();
      if (area) officers = await User.find({ ...activeAdmins, role: 'regional_admin', jurisdictionId: { $in: [area._id, ...area.ancestorIds] } }).select('_id').lean();
    }
    if (!officers.length) {
      officers = await User.find({ role: 'admin', isSuspended: { $ne: true }, authorityId: null, jurisdictionId: null }).select('_id').lean();
    }
    const contacts = wardId ? await User.find({
      role: 'citizen', isSuspended: { $ne: true }, representativeWardId: wardId,
      $or: [{ isEmailVerified: true }, { isPhoneVerified: true }],
    }).select('_id').lean() : [];
    const previous = contacts.length ? await Notification.distinct('userId', {
      userId: { $in: contacts.map(({ _id }) => _id) }, type: 'corporator_report', reportId: report._id,
    }) : [];
    const alreadyNotified = new Set(previous.map(String));

    const recipients = officers.map((officer) => ({
      userId: officer._id,
      type: 'ward_new_report',
      title: 'New civic report',
      message: 'Sign in to review the report in your staff queue.',
      reportId: report._id,
      reportCategory: report.category,
      link: `/admin?ticket=${report._id}`,
    }));
    for (const contact of contacts) {
      if (alreadyNotified.has(String(contact._id))) continue;
      recipients.push({
        userId: contact._id, type: 'corporator_report', title: 'New ward report',
        message: 'A civic report was received in your assigned ward.', reportId: report._id, link: '',
      });
    }
    if (!recipients.length) return;
    const notifications = await Notification.insertMany(recipients);
    for (const notification of notifications) {
      io?.to(`user:${notification.userId}`).emit('notification:new', notificationView(notification));
    }
  } catch (err) {
    console.warn('⚠️ notifyOfficersNewReport skipped:', err.message);
  }
};

module.exports = {
  createAndEmitNotification,
  notifyReportStatusUpdated,
  notifyOfficersNewReport,
  notificationView,
};
