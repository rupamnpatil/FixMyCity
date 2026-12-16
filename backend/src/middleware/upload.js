const multer = require('multer');

const storage = multer.memoryStorage();

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

/**
 * Inspect buffer magic bytes so clients cannot bypass mimetype checks
 * by renaming arbitrary payloads or scripts to `.jpg`.
 */
const validateImageBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  // HEIC / HEIF / AVIF (ISO BMFF `ftyp` box at offset 4)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return true;

  return false;
};

const fileFilter = (req, file, cb) => {
  if (file.mimetype && ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

upload.validateImageBuffer = validateImageBuffer;

const voiceMimeTypes = new Set(['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/webm', 'audio/ogg']);
upload.validateVoiceBuffer = ({ mimetype, buffer }) => {
  if (!buffer || buffer.length < 12 || !voiceMimeTypes.has(mimetype)) return false;
  if (mimetype === 'audio/webm') return buffer.readUInt32BE(0) === 0x1a45dfa3;
  if (mimetype === 'audio/ogg') return buffer.toString('ascii', 0, 4) === 'OggS';
  return buffer.toString('ascii', 4, 8) === 'ftyp';
};

upload.reportEvidence = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8 },
  fileFilter(req, file, cb) {
    if (file.fieldname === 'photo') return fileFilter(req, file, cb);
    return voiceMimeTypes.has(file.mimetype)
      ? cb(null, true)
      : cb(Object.assign(new Error('Use a supported audio recording.'), { statusCode: 400 }));
  },
}).fields([{ name: 'photo', maxCount: 1 }, { name: 'voice', maxCount: 1 }]);

module.exports = upload;
