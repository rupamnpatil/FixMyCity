const mongoose = require('mongoose');
require('dotenv').config({ quiet: true });
const Report = require('../models/Report');
const { cloudinary, isCloudinaryConfigured, readPhotoAsset } = require('../config/cloudinary');

async function makePrivate(asset) {
  const options = { resource_type: 'image', type: 'authenticated' };
  let result;
  try {
    result = await cloudinary.uploader.rename(asset.publicId, asset.publicId, {
      resource_type: 'image', type: 'upload', to_type: 'authenticated', overwrite: false, invalidate: true,
    });
  } catch (error) {
    if (error.http_code !== 404) throw error;
    // A previous run can have moved the file before it finished updating MongoDB.
    result = await cloudinary.api.resource(asset.publicId, options);
  }
  const next = readPhotoAsset(result.secure_url);
  if (!next || next.type !== 'authenticated' || next.cloud !== asset.cloud || next.publicId !== asset.publicId) {
    throw new Error('Cloudinary did not return the expected authenticated photo.');
  }
  return result.secure_url;
}

async function run(apply) {
  const configuredCloud = process.env.CLOUDINARY_CLOUD_NAME;
  const summary = { publicReferences: 0, updatedReferences: 0, inlineImages: 0, outsideConfiguredStorage: 0, failed: 0 };
  if (!process.env.MONGO_URI || !configuredCloud || (apply && !isCloudinaryConfigured())) {
    throw new Error('Configure MONGO_URI and Cloudinary for the intended environment.');
  }
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Checking stored report photos in database ${mongoose.connection.name}.`);
  const reports = Report.find({ $or: [
    { photoUrl: { $gt: '' } }, { resolvedPhotoUrl: { $gt: '' } }, { 'corroborations.photoUrl': { $gt: '' } },
  ] }).select('photoUrl resolvedPhotoUrl corroborations.photoUrl corroborations._id').lean().cursor();

  for await (const report of reports) {
    const references = [
      { field: 'photoUrl', url: report.photoUrl },
      { field: 'resolvedPhotoUrl', url: report.resolvedPhotoUrl },
      ...(report.corroborations || []).map((item) => ({
        field: 'corroborations.$.photoUrl', url: item.photoUrl, evidenceId: item._id,
      })),
    ];
    for (const { field, url, evidenceId } of references) {
      if (!url) continue;
      if (url.startsWith('data:image/')) {
        summary.inlineImages++;
        continue;
      }
      const asset = readPhotoAsset(url);
      if (!asset || asset.cloud !== configuredCloud) {
        summary.outsideConfiguredStorage++;
        continue;
      }
      if (asset.type !== 'upload') continue;
      summary.publicReferences++;
      if (!apply) continue;
      try {
        const privateUrl = await makePrivate(asset);
        const before = evidenceId
          ? { corroborations: { $elemMatch: { _id: evidenceId, photoUrl: url } } }
          : { [field]: url };
        const update = await Report.updateOne({ _id: report._id, ...before }, { $set: { [field]: privateUrl } });
        summary.updatedReferences += update.modifiedCount;
      } catch {
        summary.failed++;
      }
    }
  }
  console.log(summary);
  if (!apply) console.log('Dry run. Use --apply to change photo access in the configured environment.');
  if (summary.failed) process.exitCode = 1;
}

if (require.main === module) {
  run(process.argv.includes('--apply')).catch(() => {
    console.error('Photo privacy check or migration failed. Verify the configured database and media service.');
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}
