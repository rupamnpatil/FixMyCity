require('express-async-errors');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const mongoose = require('mongoose');
const Report = require('./models/Report');
const Authority = require('./models/Authority');
const errorHandler = require('./middleware/errorHandler');
const { corsOriginCallback } = require('./utils/corsConfig');

const authRoutes = require('./routes/authRoutes');
const reportRoutes = require('./routes/reportRoutes');
const authorityRoutes = require('./routes/authorityRoutes');
const userRoutes = require('./routes/userRoutes');
const announcementRoutes = require('./routes/announcementRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const jurisdictionRoutes = require('./routes/jurisdictionRoutes');

const app = express();
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS, 10) || 30000;
app.set('query parser', 'simple');

// Trust reverse proxy headers (Render, Cloudflare, Nginx) for accurate IP rate limiting
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin: corsOriginCallback,
    credentials: true,
  })
);

if (process.env.NODE_ENV !== 'test') {
  morgan.token('request-path', (req) => req.path);
  app.use(morgan(':method :request-path :status :response-time ms'));
}

// Per-request timeout guard registered before routes so stalled handlers never hang indefinitely
app.use((req, res, next) => {
  const timeout = setTimeout(() => {
    if (!res.headersSent) {
      res.status(504).json({
        success: false,
        message: 'The request timed out. Please try again.',
      });
    }
  }, REQUEST_TIMEOUT_MS);

  res.on('finish', () => clearTimeout(timeout));
  res.on('close', () => clearTimeout(timeout));
  next();
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please slow down and try again shortly.',
  },
});

app.use('/api', apiLimiter);
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get('/', (req, res) =>
  res.json({
    status: 'ok',
    service: 'Civic Maintenance Platform API',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  })
);

app.get('/ready', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ ready });
});

// Graceful check for DB readiness before handling /api routes (exempt lightweight geocoding proxy)
app.use((req, res, next) => {
  if (
    req.path.startsWith('/api') &&
    !req.path.includes('/search/locations') &&
    mongoose.connection.readyState !== 1
  ) {
    return res.status(503).json({
      success: false,
      message: 'Service temporarily unavailable. Please try again shortly.',
    });
  }
  next();
});

app.get('/api/public/stats', async (req, res) => {
  const [rows, wardCount] = await Promise.all([
    Report.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Authority.countDocuments({ wardId: null }),
  ]);
  const reportCount = rows.reduce((total, row) => total + row.count, 0);
  const resolvedCount = rows.find((row) => row._id === 'resolved')?.count ?? 0;
  res.set('Cache-Control', 'public, max-age=60').json({ reportCount, resolvedCount, wardCount });
});

app.get('/api/public/wards', async (_req, res) => {
  const wards = await Authority.find({ wardId: null }).select('name').sort({ name: 1 }).lean();
  res.json({ wards });
});

app.use('/api/auth', authRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/authorities', authorityRoutes);
app.use('/api/users', userRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/jurisdictions', jurisdictionRoutes);

app.use((req, res) =>
  res.status(404).json({ success: false, message: 'Route not found' })
);

app.use(errorHandler);

module.exports = app;
