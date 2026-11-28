const jwt = require('jsonwebtoken');
const User = require('../models/User');

const initSocket = (io) => {
  // Authenticate socket connections via JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('No token'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select(
        '-password -phoneOtp -emailOtp -resetPasswordOtp'
      );
      if (!user) return next(new Error('User not found'));
      const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
      const userTv = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
      if (tokenTv !== userTv) return next(new Error('Session invalidated'));
      if (user.isSuspended) return next(new Error('Account suspended'));
      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    if (process.env.NODE_ENV !== 'production') {
      console.log(`🔌 Socket connected: ${user.email} (${user.role})`);
    }

    socket.join(`user:${user._id}`);

    if (user.role === 'admin') {
      if (user.authorityId) {
        socket.join(`admins:ward:${user.authorityId}`);
      } else {
        socket.join('admins:global');
      }
    } else {
      socket.join('citizens');
    }

    socket.on('disconnect', () => {
      if (process.env.NODE_ENV !== 'production') {
        console.log(`🔌 Socket disconnected: ${user.email}`);
      }
    });
  });
};

module.exports = initSocket;
