const mongoose = require('mongoose');
const Notification = require('../models/Notification');

exports.getMyNotifications = async (req, res) => {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ userId: req.user._id }).sort('-createdAt').limit(40).lean(),
    Notification.countDocuments({ userId: req.user._id, read: false }),
  ]);

  res.json({
    success: true,
    unreadCount,
    notifications,
  });
};

exports.markNotificationRead = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid notification ID' });
  }

  const updated = await Notification.findOneAndUpdate(
    { _id: id, userId: req.user._id },
    { $set: { read: true } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Notification not found' });
  }

  const unreadCount = await Notification.countDocuments({
    userId: req.user._id,
    read: false,
  });

  res.json({ success: true, notification: updated, unreadCount });
};

exports.markAllNotificationsRead = async (req, res) => {
  await Notification.updateMany(
    { userId: req.user._id, read: false },
    { $set: { read: true } }
  );
  res.json({ success: true, unreadCount: 0 });
};
