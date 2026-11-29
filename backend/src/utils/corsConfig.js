/**
 * Shared CORS origin validator for Express and Socket.io.
 * - Allows requests without an Origin header (native mobile apps, curl, health checks).
 * - In production, only allows origins listed in CLIENT_URL (comma-separated).
 * - In non-production, also allows localhost / LAN development origins.
 */
const parseAllowedOrigins = () => {
  const raw = process.env.CLIENT_URL || '';
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
};

const isLocalDevOrigin = (origin) =>
  /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
    origin
  );

const isOriginAllowed = (origin) => {
  if (!origin) return true;

  const isProd = process.env.NODE_ENV === 'production';
  const allowedOrigins = parseAllowedOrigins();

  if (allowedOrigins.includes('*')) {
    return !isProd;
  }

  const normalized = origin.replace(/\/+$/, '');
  if (allowedOrigins.includes(normalized)) {
    return true;
  }

  if (!isProd && isLocalDevOrigin(normalized)) {
    return true;
  }

  return false;
};

const corsOriginCallback = (origin, callback) => {
  if (isOriginAllowed(origin)) {
    return callback(null, true);
  }
  return callback(new Error('Origin not allowed by CORS'));
};

module.exports = { isOriginAllowed, corsOriginCallback };
