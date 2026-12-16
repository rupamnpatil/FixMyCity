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
        transformation: [{ width: 1200, crop: 'limit' }, { quality: 'auto:good' }],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    stream.end(fileBuffer);
  });
};

const extractPublicIdFromUrl = (url) => {
  if (!url || typeof url !== 'string' || !url.includes('res.cloudinary.com')) {
    return null;
  }
  const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z0-9]+$/);
  return match ? match[1] : null;
};

const deleteFromCloudinaryByUrl = async (url) => {
  try {
    if (!isCloudinaryConfigured()) return null;
    const publicId = extractPublicIdFromUrl(url);
    if (!publicId) return null;
    return await cloudinary.uploader.destroy(publicId);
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
      allowed_formats: ['webm', 'ogg', 'm4a', 'mp4'],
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
  deleteFromCloudinaryByUrl,
  isCloudinaryConfigured,
  uploadPrivateVoice,
  privateVoiceUrl,
  deletePrivateVoice,
};
