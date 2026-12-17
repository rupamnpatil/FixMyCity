const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { notificationView } = require('../services/notificationService');
const { reportCategoryAccess } = require('../services/staffScope');

const inboxFilter = (user) => {
  const filter = { userId: user._id };
  const categories = reportCategoryAccess(user);
  if (categories) filter.$or = [{ type: 'announcement' }, { reportCategory: { $in: categories } }];
  return filter;
};

exports.getMyNotifications = async (req, res) => {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find(inboxFilter(req.user)).sort('-createdAt').limit(40).lean(),
    Notification.countDocuments({ ...inboxFilter(req.user), read: false }),
  ]);

  res.json({
    success: true,
    unreadCount,
    notifications: notifications.map(notificationView),
  });
};

exports.markNotificationRead = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid notification ID' });
  }

  const updated = await Notification.findOneAndUpdate(
    { ...inboxFilter(req.user), _id: id },
    { $set: { read: true } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Notification not found' });
  }

  const unreadCount = await Notification.countDocuments({
    ...inboxFilter(req.user),
    read: false,
  });

  res.json({ success: true, notification: notificationView(updated), unreadCount });
};

exports.markAllNotificationsRead = async (req, res) => {
  await Notification.updateMany(
    { ...inboxFilter(req.user), read: false },
    { $set: { read: true } }
  );
  res.json({ success: true, unreadCount: 0 });
};
