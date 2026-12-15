const nodemailer = require('nodemailer');

/**
 * FixMyCity Email Delivery Service
 * Supports:
 *  - Resend HTTP API (RESEND_API_KEY)
 *  - Standard SMTP via Nodemailer (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)
 */
const hasResend = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
const hasSmtp = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
const isEmailGatewayConfigured = () => hasResend() || hasSmtp();

const sendEmailMessage = async ({ to, subject, text, html, idempotencyKey }) => {
  const fromAddress =
    process.env.EMAIL_FROM || process.env.SMTP_USER;

  // 1. Resend HTTP API
  if (hasResend()) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          subject,
          text,
          html,
        }),
      });
      if (response.ok) {
        return { success: true, provider: 'Resend' };
      }
      console.warn('[Email] Resend rejected the message:', response.status);
    } catch (err) {
      console.error('[Email] Resend request failed:', err.name);
    }
  }

  // 2. Nodemailer SMTP
  // A timed-out Resend request may have been accepted. Keep retries on the same provider for keyed emails.
  if (hasSmtp() && !(idempotencyKey && hasResend())) {
    try {
      const port = parseInt(process.env.SMTP_PORT, 10) || 587;
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      await transporter.sendMail({
        from: `"FixMyCity" <${fromAddress}>`,
        to,
        subject,
        text,
        html,
      });
      return { success: true, provider: 'SMTP' };
    } catch (err) {
      console.error('[Email] SMTP request failed:', err.code || err.name);
    }
  }

  return {
    success: false,
    message: isEmailGatewayConfigured()
      ? 'Could not send the email. Try again in a moment.'
      : 'Email delivery is currently unavailable. Try again later.',
  };
};

exports.isEmailGatewayConfigured = isEmailGatewayConfigured;

exports.sendAnnouncementEmail = ({ to, notice, recipientId }) => {
  const portal = (process.env.CLIENT_URL || '').split(',').map((value) => value.trim())
    .find((value) => /^https:\/\/[^/\s]+\/?$/i.test(value))?.replace(/\/$/, '');
  const area = notice.emailDelivery.wardName || 'all configured wards';
  const title = notice.title.replace(/[\r\n\u2028\u2029]+/g, ' ');
  const priority = notice.priority === 'urgent' ? 'Urgent alert' : 'Local alert';
  const expiry = notice.expiresAt && new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(notice.expiresAt);

  return sendEmailMessage({
    to,
    subject: `FixMyCity ${priority}: ${title}`,
    text: [
      `${priority} for ${area}`,
      notice.title,
      notice.body,
      ...(expiry ? [`Expires ${expiry} IST`] : []),
      portal ? `See alerts: ${portal}/app/alerts` : '',
      'You received this email because you signed up for local alerts in FixMyCity.',
      portal ? `Change or turn off email alerts: ${portal}/app/profile#residence` : 'Manage email alerts in your FixMyCity profile.',
    ].filter(Boolean).join('\n\n'),
    idempotencyKey: `announcement/${notice._id}/${recipientId}`,
  });
};

exports.sendEmailOtp = async (email, otp, name = 'Citizen', purpose = 'verification') => {
  const isReset = purpose === 'password_reset';
  const subject = isReset
    ? 'Reset Your FixMyCity Password'
    : 'Your FixMyCity Verification Code';
  const actionText = isReset
    ? 'Use the verification code below to reset your FixMyCity password:'
    : 'Use the verification code below to verify your FixMyCity citizen account:';
  const text = `Hello ${name},\n\n${actionText}\n\n${otp}\n\nThis code expires in 10 minutes. Do not share it with anyone.\n\n- FixMyCity Team`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #0B1F3A;">${isReset ? 'Password Reset' : 'FixMyCity Verification'}</h2>
      <p style="color: #475569; font-size: 14px; line-height: 1.5;">
        Hello ${name},<br/><br/>
        ${actionText}
      </p>
      <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 16px; text-align: center; margin: 20px 0;">
        <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #0B1F3A;">${otp}</span>
      </div>
      <p style="color: #64748b; font-size: 12px;">
        This code expires in 10 minutes. If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  return sendEmailMessage({ to: email, subject, text, html });
};

const STATUS_DISPLAY = {
  submitted: 'Submitted',
  assigned: 'Assigned to Municipal Team',
  in_progress: 'Repair In Progress',
  resolved: 'Resolved',
  rejected: 'Closed / Rejected',
};

exports.sendStatusUpdateEmail = async ({
  to,
  name = 'Citizen',
  reportId,
  category,
  status,
  note,
  address,
  resolvedPhotoUrl,
}) => {
  if (!to || process.env.NODE_ENV === 'test') return { skipped: true };
  if (!isEmailGatewayConfigured()) return { skipped: true, reason: 'unconfigured' };

  const statusLabel = STATUS_DISPLAY[status] || status;
  const issueLabel = String(category || 'civic issue').replace(/_/g, ' ');
  const portalUrl = (process.env.CLIENT_URL || '').split(',')[0]?.trim().replace(/\/+$/, '');
  const ticketUrl = portalUrl && reportId ? `${portalUrl}/app/ticket/${reportId}` : '';

  const subject = `FixMyCity Update: Your ${issueLabel} report is ${statusLabel}`;
  const text = [
    `Hello ${name},`,
    '',
    `Your civic report (${issueLabel}${address ? ` at ${address}` : ''}) has been updated to: ${statusLabel}.`,
    note ? `Officer note: ${note}` : '',
    resolvedPhotoUrl ? `Repair proof photo: ${resolvedPhotoUrl}` : '',
    ticketUrl ? `Track details: ${ticketUrl}` : '',
    '',
    '- FixMyCity Municipal Portal',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="margin: 0 0 6px; font-size: 11px; font-weight: 800; color: #0F766E; text-transform: uppercase; letter-spacing: 1px;">Civic Status Update</p>
      <h2 style="margin: 0 0 12px; color: #0B1F3A;">${statusLabel}</h2>
      <p style="color: #475569; font-size: 14px; line-height: 1.5;">
        Hello ${name},<br/><br/>
        Your <strong>${issueLabel}</strong> report${address ? ` near <strong>${address}</strong>` : ''} has moved to <strong>${statusLabel}</strong>.
      </p>
      ${
        note
          ? `<div style="background: #f8fafc; border-left: 4px solid #0B1F3A; padding: 12px 14px; margin: 16px 0; font-size: 13px; color: #1e293b;"><strong>Officer Remark:</strong> ${note}</div>`
          : ''
      }
      ${
        resolvedPhotoUrl
          ? `<div style="margin: 16px 0;"><p style="font-size: 12px; font-weight: 700; color: #065f46;">Resolution Proof Photo:</p><img src="${resolvedPhotoUrl}" alt="Repair proof" style="max-width: 100%; border-radius: 8px; border: 1px solid #cbd5e1;" /></div>`
          : ''
      }
      ${
        ticketUrl
          ? `<a href="${ticketUrl}" style="display: inline-block; margin-top: 8px; background: #0B1F3A; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 18px; border-radius: 8px;">View Report Timeline</a>`
          : ''
      }
    </div>
  `;

  return sendEmailMessage({ to, subject, text, html });
};
