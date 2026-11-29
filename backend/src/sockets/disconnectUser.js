module.exports = function disconnectUser(req, userId) {
  const io = req.app?.get('io');
  io?.in(`user:${userId}`).disconnectSockets(true);
};
