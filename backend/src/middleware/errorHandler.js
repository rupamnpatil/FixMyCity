const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || (res.statusCode && res.statusCode !== 200 ? res.statusCode : 500);
  let message = err.message || 'Server Error';

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    message = 'Uploaded file exceeds the 5 MB limit.';
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = 'Send one evidence file with the report.';
  } else if (err.message === 'Only image files are allowed') {
    statusCode = 400;
    message = 'Only valid image files (JPEG, PNG, WebP, GIF, HEIC) are allowed.';
  } else if (err.message === 'Origin not allowed by CORS') {
    statusCode = 403;
    message = 'Origin not allowed by CORS.';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  } else if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `${field} already exists.`;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid ID format.';
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Invalid or expired authentication token.';
  }

  if (statusCode >= 500) {
    if (process.env.NODE_ENV === 'production') {
      console.error('API request failed.', { statusCode, type: err.name, code: err.code });
    } else if (process.env.NODE_ENV !== 'test') {
      console.error('API request failed:', err.message);
    }
    message = 'Internal server error.';
  }

  res.status(statusCode).json({
    success: false,
    message,
  });
};

module.exports = errorHandler;
