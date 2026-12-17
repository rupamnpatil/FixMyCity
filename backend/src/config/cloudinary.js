const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

const uploadToCloudinary = (fileBuffer, folder = 'civic_reports') => {
  if (!isCloudinaryConfigured()) {
    const err = new Error('Media storage service is not configured.');
    err.statusCode = 503;
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        type: 'authenticated',
        transformation: [{ width: 1200, crop: 'limit' }, { quality: 'auto:good', flags: 'strip_profile' }],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    stream.end(fileBuffer);
  });
};

const readPhotoAsset = (url) => {
  if (typeof url !== 'string') return null;
  const match = url.match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/(upload|authenticated)\/(?:s--[\w-]+--\/)?(?:v\d+\/)?([^?#]+)\.([a-z\d]+)$/i);
  return match ? { cloud: match[1], type: match[2], publicId: match[3], format: match[4] } : null;
};

const reportPhotoUrl = (url) => {
  if (!url) return '';
  const asset = readPhotoAsset(url);
  if (asset?.type !== 'authenticated') return url;
  if (!isCloudinaryConfigured() || asset.cloud !== process.env.CLOUDINARY_CLOUD_NAME) return '';
  return cloudinary.utils.private_download_url(asset.publicId, asset.format, {
    type: asset.type, resource_type: 'image', attachment: false, expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
};

const deleteFromCloudinaryByUrl = async (url) => {
  try {
    if (!isCloudinaryConfigured()) return null;
    const asset = readPhotoAsset(url);
    if (!asset || asset.cloud !== process.env.CLOUDINARY_CLOUD_NAME) return null;
    return await cloudinary.uploader.destroy(asset.publicId, { resource_type: 'image', type: asset.type, invalidate: true });
  } catch (err) {
    console.warn('⚠️ Cloudinary delete warning:', err.message);
    return null;
  }
};

const voiceOptions = { type: 'authenticated', resource_type: 'video' };
const deletePrivateVoice = async (voice) => {
  if (!voice?.publicId || !isCloudinaryConfigured()) return;
  await cloudinary.uploader.destroy(voice.publicId, voiceOptions).catch((err) => {
    console.warn('Voice evidence cleanup failed:', err.message);
  });
};

const uploadPrivateVoice = async (buffer) => {
  if (!isCloudinaryConfigured()) {
    throw Object.assign(new Error('Media storage service is not configured.'), { statusCode: 503 });
  }
  const asset = await new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({
      ...voiceOptions,
      folder: 'civic_voice',
      format: 'm4a',
      media_metadata: true,
    }, (error, result) => error ? reject(error) : resolve(result)).end(buffer);
  });
  const voice = { publicId: asset.public_id, format: asset.format };
  if (asset.format !== 'm4a' || !Number.isFinite(asset.duration) || asset.duration <= 0 || asset.duration > 47 ||
      asset.video?.codec || !asset.audio?.codec) {
    await deletePrivateVoice(voice);
    throw Object.assign(new Error('Record up to 45 seconds of audio.'), { statusCode: 400 });
  }
  return voice;
};

const privateVoiceUrl = (voice) => cloudinary.utils.private_download_url(voice.publicId, voice.format, {
  ...voiceOptions, attachment: false, expires_at: Math.floor(Date.now() / 1000) + 180,
});

module.exports = {
  cloudinary,
  uploadToCloudinary,
  readPhotoAsset,
  reportPhotoUrl,
  deleteFromCloudinaryByUrl,
  isCloudinaryConfigured,
  uploadPrivateVoice,
  privateVoiceUrl,
  deletePrivateVoice,
};
