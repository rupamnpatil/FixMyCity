const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config(); // fallback

if (process.env.NODE_ENV === 'production' && Buffer.byteLength(process.env.JWT_SECRET?.trim() || '', 'utf8') < 32) {
  console.error('JWT_SECRET must contain at least 32 bytes in production. Generate a new random secret before starting the API.');
  process.exit(1);
}

const dns = require('dns');
// Set public DNS to resolve Atlas SRV records reliably
if (dns.setDefaultResultOrder) dns.setDefaultResultOrder('ipv4first');
try { dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']); } catch (e) {}

const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const app = require('./app');
const connectDB = require('./config/db');
const initSocket = require('./sockets/socketHandler');
const { startAnnouncementEmailDelivery } = require('./services/announcementEmailService');
const { corsOriginCallback, isOriginAllowed } = require('./utils/corsConfig');

const PORT = process.env.PORT || 5000;
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS, 10) || 30000;

(async () => {
  // Attempt database connection
  try {
    await connectDB();
  } catch (err) {
    console.warn('⚠️ Starting HTTP & WebSocket server in standby mode while database reconnects...');
    const retryInterval = setInterval(async () => {
      try {
        if (mongoose.connection.readyState === 0) {
          console.log('🔄 Retrying MongoDB connection...');
          await connectDB();
          clearInterval(retryInterval);
        }
      } catch (retryErr) {
        // Suppress repeated stack trace during retry
      }
    }, 10000);
  }

  const server = http.createServer(app);

  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.timeout = REQUEST_TIMEOUT_MS;
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  const io = new Server(server, {
    allowRequest: (req, callback) => callback(null, isOriginAllowed(req.headers.origin)),
    cors: {
      origin: corsOriginCallback,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 25000,
    transports: ['websocket', 'polling'],
  });

  initSocket(io);

  // Make io accessible in controllers
  app.set('io', io);
  startAnnouncementEmailDelivery();

  server.listen(PORT, () =>
    console.log(`🚀 Server running on http://localhost:${PORT}`)
  );
})();
