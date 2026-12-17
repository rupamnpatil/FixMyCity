const Authority = require('../models/Authority');
const Jurisdiction = require('../models/Jurisdiction');

const isNationalAdmin = (user) => user?.role === 'admin' && !user.authorityId && !user.jurisdictionId;
const canSupervise = (req) => isNationalAdmin(req.user) || Boolean(req.staffScope && req.user.isAreaOfficial === true);
const reportCategoryAccess = (user) => user?.role !== 'citizen' && !isNationalAdmin(user) &&
  user?.isAreaOfficial !== true && Array.isArray(user?.reportCategories) ? user.reportCategories : null;
const inJurisdiction = (scope, area) => Boolean(area && (!scope || String(scope._id) === String(area._id)
  || area.ancestorIds.some((id) => String(id) === String(scope._id))));
const jurisdictionFilter = (scope) => scope ? { $or: [{ _id: scope._id }, { ancestorIds: scope._id }] } : {};

async function wardFilter(scope) {
  const municipalities = scope.type === 'municipality' ? [scope._id]
    : await Jurisdiction.distinct('_id', { type: 'municipality', ancestorIds: scope._id });
  return { wardId: null, municipalityId: { $in: municipalities } };
}

function scopedWards(req) {
  req.scopedWards ??= wardFilter(req.staffScope);
  return req.scopedWards;
}

async function scopedTeamIds(req) {
  if (!req.staffScope) return null;
  if (!req.scopedTeams) {
    req.scopedTeams = (async () => {
      const wards = await Authority.distinct('_id', await scopedWards(req));
      return Authority.distinct('_id', { $or: [{ _id: { $in: wards } }, { wardId: { $in: wards } }] });
    })();
  }
  return req.scopedTeams;
}

async function scopedReportFilter(req) {
  const teamIds = await scopedTeamIds(req);
  return teamIds ? { $or: [{ authorityId: { $in: teamIds } }, { authorityId: null, municipalityId: (await scopedWards(req)).municipalityId }] } : null;
}

module.exports = { isNationalAdmin, canSupervise, reportCategoryAccess, inJurisdiction, jurisdictionFilter, scopedWards, scopedTeamIds, scopedReportFilter };
