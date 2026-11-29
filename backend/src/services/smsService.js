const normalizeIndianMobile = (phone) => {
  if (typeof phone !== 'string') return '';
  return phone.trim().replace(/[\s()-]/g, '').match(/^(?:\+?91)?([6-9]\d{9})$/)?.[1] || '';
};

const hasFast2Sms = () => Boolean(
  process.env.FAST2SMS_API_KEY && process.env.FAST2SMS_DLT_SENDER_ID && process.env.FAST2SMS_DLT_MESSAGE_ID
);
const hasTwilio = () => Boolean(
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER
);

exports.normalizeIndianMobile = normalizeIndianMobile;
exports.isSmsGatewayConfigured = () => hasFast2Sms() || hasTwilio();

exports.sendSmsOtp = async (phone, otp) => {
  try {
    if (hasFast2Sms()) {
      const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          authorization: process.env.FAST2SMS_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'dlt',
          sender_id: process.env.FAST2SMS_DLT_SENDER_ID,
          message: process.env.FAST2SMS_DLT_MESSAGE_ID,
          variables_values: otp,
          numbers: phone,
        }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.return === true) return { success: true };
      console.warn('[SMS] Fast2SMS rejected the request:', response.status);
    } else if (hasTwilio()) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const auth = Buffer.from(sid + ':' + process.env.TWILIO_AUTH_TOKEN).toString('base64');
      const response = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Basic ' + auth },
        body: new URLSearchParams({
          To: '+91' + phone,
          From: process.env.TWILIO_PHONE_NUMBER,
          Body: '[FixMyCity] Your verification code is ' + otp + '. Valid for 10 minutes. Do not share this OTP with anyone.',
        }),
      });
      if (response.ok) return { success: true };
      console.warn('[SMS] Twilio rejected the request:', response.status);
    }
  } catch (err) {
    console.warn('[SMS] Delivery request failed:', err.name);
  }

  return { success: false };
};
