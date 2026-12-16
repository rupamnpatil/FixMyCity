const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const { normalizeAreaName, normalizeDistrictName, normalizeCityGeometry } = require('./geocoderService');

const stateNames = new Map(Object.entries({
  1: 'Jammu and Kashmir', 2: 'Himachal Pradesh', 3: 'Punjab', 4: 'Chandigarh', 5: 'Uttarakhand',
  6: 'Haryana', 7: 'Delhi', 8: 'Rajasthan', 9: 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim',
  12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura',
  17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh',
  23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu',
  27: 'Maharashtra', 28: 'Andhra Pradesh', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep',
  32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands',
  36: 'Telangana', 38: 'Ladakh',
}));

const sourceLabel = 'Swachh Bharat Mission (Urban) via bharatlas';
const catalog = () => mongoose.connection.collection('municipal_catalog');
const releases = () => mongoose.connection.collection('municipal_catalog_releases');
const value = (field) => String(field ?? '').trim();

function prepareMunicipalCatalog(input) {
  const data = JSON.parse(input);
  if (data.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length) {
    throw new Error('Choose the full SBM urban local body GeoJSON file.');
  }

  const codeCounts = new Map();
  for (const feature of data.features) {
    const code = value(feature?.properties?.ulbcode);
    codeCounts.set(code, (codeCounts.get(code) || 0) + 1);
  }

  const records = [];
  for (const feature of data.features) {
    const fields = feature?.properties || {};
    const code = value(fields.ulbcode);
    const name = value(fields.ulbnm);
    const district = value(fields.distnm);
    const state = stateNames.get(String(Number(value(fields.stcode))));
    if (!/^\d{1,15}$/.test(code) || codeCounts.get(code) !== 1 || !name || !district || !state) continue;
    const geometry = normalizeCityGeometry(feature.geometry);
    if (!geometry) continue;
    records.push({ code, name, district, state, nameKey: normalizeAreaName(name), districtKey: normalizeDistrictName(district),
      stateKey: normalizeAreaName(state), geometry });
  }

  if (!records.length) throw new Error('The file has no uniquely identified municipal boundaries that FixMyCity can use.');
  const release = createHash('sha256').update(input).digest('hex');
  return { release, records, skipped: data.features.length - records.length };
}

async function publishMunicipalCatalog({ release, records, skipped }) {
  await Promise.all([
    catalog().createIndex({ release: 1, code: 1 }, { unique: true }),
    catalog().createIndex({ release: 1, stateKey: 1, districtKey: 1, nameKey: 1 }),
  ]);
  const batchSize = 50;
  for (let offset = 0; offset < records.length; offset += batchSize) {
    await catalog().bulkWrite(records.slice(offset, offset + batchSize).map((record) => ({
      updateOne: { filter: { release, code: record.code }, update: { $setOnInsert: { ...record, release } }, upsert: true },
    })), { ordered: false });
  }
  await releases().updateOne({ _id: 'active' }, { $set: { release, count: records.length, skipped, publishedAt: new Date() } }, { upsert: true });
}

const getActiveMunicipalCatalog = () => releases().findOne({ _id: 'active' });

function searchMunicipalCatalog(release, area, query) {
  const filter = { release, ...area };
  if (query) filter.nameKey = { $regex: RegExp.escape(normalizeAreaName(query)) };
  return catalog().find(filter, { projection: { _id: 0, code: 1, name: 1, district: 1, state: 1 } })
    .sort({ nameKey: 1, code: 1 }).limit(30).toArray();
}

const findMunicipalBoundary = (release, area, code) => catalog().findOne({ release, ...area, code });
const municipalLabel = ({ name, district, state }) => `${name}, ${district}, ${state}`;

module.exports = { prepareMunicipalCatalog, publishMunicipalCatalog, getActiveMunicipalCatalog, searchMunicipalCatalog,
  findMunicipalBoundary, municipalLabel, sourceLabel };
