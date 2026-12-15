const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const mongoose = require('mongoose');
const Announcement = require('../models/Announcement');
const Authority = require('../models/Authority');
const User = require('../models/User');
const email = require('./emailService');

const pollMs = 5_000;
const leaseMs = 3 * 60_000;
const batchSize = 12;
const retryMs = [30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000];

async function processAnnouncementEmails() {
  const now = new Date();
  const lease = randomUUID();
  const notice = await Announcement.findOneAndUpdate(
    { 'emailDelivery.nextAttemptAt': { $lte: now } },
    { $set: { 'emailDelivery.lease': lease, 'emailDelivery.nextAttemptAt': new Date(now.getTime() + leaseMs) } },
    { returnDocument: 'after', sort: { 'emailDelivery.nextAttemptAt': 1 } },
  ).select('+emailDelivery').lean();
  if (!notice) return;

  const claim = { _id: notice._id, 'emailDelivery.lease': lease };
  const complete = (state = 'complete') => Announcement.updateOne(claim, {
    $set: { 'emailStatus.state': state },
    $unset: { emailDelivery: 1 },
  });
  if (notice.expiresAt && notice.expiresAt <= now) return complete('expired');

  const ward = notice.emailDelivery.wardId || notice.authorityId;
  const wardIds = await Authority.distinct('_id', { wardId: null, ...(ward ? { _id: ward } : {}) });
  if (!wardIds.length) return complete();
  const audience = {
    role: 'citizen',
    isSuspended: { $ne: true },
    isEmailVerified: true,
    'residence.wardId': ward || { $in: wardIds },
    'residence.emailAlerts': true,
  };

  let { cursor, attempts = 0 } = notice.emailDelivery;
  for (let index = 0; index < batchSize; index += 1) {
    const recipient = await User.findOne({ ...audience, ...(cursor ? { _id: { $gt: cursor } } : {}) })
      .sort('_id').select('_id email').lean();
    if (!recipient) return complete();

    // Check the alert again before delivery and renew the lease so another worker cannot claim it mid-send.
    const checkedAt = new Date();
    const renewed = await Announcement.updateOne(
      { ...claim, $or: [{ expiresAt: null }, { expiresAt: { $gt: checkedAt } }] },
      { $set: { 'emailDelivery.nextAttemptAt': new Date(checkedAt.getTime() + leaseMs) } },
    );
    if (!renewed.matchedCount) return complete('expired');

    if (String(recipient._id) !== String(notice.emailDelivery.retryRecipient)) attempts = 0;
    const result = await email.sendAnnouncementEmail({ to: recipient.email, notice, recipientId: recipient._id });
    if (!result.success && attempts < retryMs.length) {
      return Announcement.updateOne(claim, {
        $set: {
          'emailDelivery.retryRecipient': recipient._id,
          'emailDelivery.attempts': attempts + 1,
          'emailDelivery.nextAttemptAt': new Date(Date.now() + retryMs[attempts]),
        },
        $unset: { 'emailDelivery.lease': 1 },
      });
    }
    if (!result.success) console.warn('Alert email delivery exhausted retries.', { announcementId: String(notice._id) });

    cursor = recipient._id;
    attempts = 0;
    const checkpoint = await Announcement.updateOne(claim, {
      $set: { 'emailDelivery.cursor': cursor, 'emailDelivery.attempts': attempts },
      $inc: { [result.success ? 'emailStatus.accepted' : 'emailStatus.failed']: 1 },
      $unset: { 'emailDelivery.retryRecipient': 1 },
    });
    if (!checkpoint.matchedCount) return;
    await delay(600);
  }

  return Announcement.updateOne(claim, {
    $set: { 'emailDelivery.nextAttemptAt': new Date() },
    $unset: { 'emailDelivery.lease': 1 },
  });
}

function startAnnouncementEmailDelivery() {
  if (process.env.NODE_ENV === 'test') return;
  let running = false;
  setInterval(async () => {
    if (running || mongoose.connection.readyState !== 1 || !email.isEmailGatewayConfigured()) return;
    running = true;
    try { await processAnnouncementEmails(); }
    catch (error) { console.warn('Could not process alert email queue.', { type: error.name }); }
    finally { running = false; }
  }, pollMs).unref();
}

module.exports = { processAnnouncementEmails, startAnnouncementEmailDelivery };
