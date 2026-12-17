const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { reportCategoryAccess } = require('../services/staffScope');

const initSocket = (io) => {
  // Authenticate socket connections via JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('No token'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (typeof decoded.exp !== 'number') return next(new Error('Session expiration required'));
      const user = await User.findById(decoded.id).select(
        '-password -phoneOtp -emailOtp -resetPasswordOtp'
      );
      if (!user) return next(new Error('User not found'));
      const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
      const userTv = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
      if (tokenTv !== userTv) return next(new Error('Session invalidated'));
      if (user.isSuspended) return next(new Error('Account suspended'));
      if (decoded.exp * 1000 <= Date.now()) return next(new Error('Session expired'));
      socket.user = user;
      socket.data.expiresAt = decoded.exp * 1000;
      next();
    } catch (err) {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    const expiryTimer = setTimeout(() => socket.disconnect(true), Math.max(0, Math.min(socket.data.expiresAt - Date.now(), 2 ** 31 - 1)));
    if (process.env.NODE_ENV !== 'production') {
      console.log('Socket connected.');
    }

    socket.join(`user:${user._id}`);
    const joinQueue = (room) => {
      const categories = reportCategoryAccess(user);
      if (categories === null) socket.join(room);
      else for (const category of categories) socket.join(`${room}:${category}`);
    };

    if (user.role === 'admin' && !user.jurisdictionId) {
      if (user.authorityId) {
        joinQueue(`admins:ward:${user.authorityId}`);
        socket.join(`alerts:ward:${user.authorityId}`);
      } else {
        socket.join('admins:global');
      }
    } else if (user.role === 'regional_admin' && user.jurisdictionId && !user.authorityId) {
      joinQueue(`admins:area:${user.jurisdictionId}`);
      socket.join(`alerts:area:${user.jurisdictionId}`);
    } else if (user.role === 'citizen') {
      socket.join('citizens');
    }

    socket.on('disconnect', () => {
      clearTimeout(expiryTimer);
      if (process.env.NODE_ENV !== 'production') {
        console.log('Socket disconnected.');
      }
    });
  });
};

module.exports = initSocket;
