const Authority = require('../models/Authority');
const Jurisdiction = require('../models/Jurisdiction');

function emitQueueRoom(io, room, category, event, payload) {
  io.to(room).emit(event, payload);
  if (category) io.to(`${room}:${category}`).emit(event, payload);
}

// Follow the same ownership as the report queue, including older team-assigned tickets.
async function queueAreas({ authorityId, municipalityId }) {
  let cityId = municipalityId?._id || municipalityId;
  if (authorityId) {
    const team = await Authority.findById(authorityId._id || authorityId).select('wardId municipalityId').lean();
    const ward = team?.wardId ? await Authority.findById(team.wardId).select('municipalityId').lean() : team;
    cityId = ward?.municipalityId;
  }
  if (!cityId) return [];
  const city = await Jurisdiction.findById(cityId).select('ancestorIds').lean();
  return city ? [city._id, ...city.ancestorIds].map(String) : [];
}

async function emitAreaQueueEvent(io, event, payload, queue, previousQueue) {
  if (!io) return;
  try {
    const [current, previous] = await Promise.all([
      queueAreas(queue), previousQueue ? queueAreas(previousQueue) : [],
    ]);
    for (const area of previous) {
      if (!current.includes(area)) emitQueueRoom(io, `admins:area:${area}`, queue.category, 'report:deleted', { id: String(payload._id) });
    }
    for (const area of current) emitQueueRoom(io, `admins:area:${area}`, queue.category, event, payload);
  } catch (error) {
    // A live update failure must not turn an already saved report into a failed submission.
    console.warn('Area queue notification unavailable.', { type: error.name });
  }
}

module.exports = { emitAreaQueueEvent, emitQueueRoom, queueAreas };
