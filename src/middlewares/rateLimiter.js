const rateLimit = require('express-rate-limit');

const createLimiter = (windowMs, max) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 429,
      message: 'Too many requests. Please wait and try again.',
    },
  });

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 429,
    message: 'Too many requests. Please wait and try again.',
  },
});

const checkoutLimiter = createLimiter(15 * 60 * 1000, 12);
const trackOrderLimiter = createLimiter(15 * 60 * 1000, 20);
const verifyLimiter = createLimiter(15 * 60 * 1000, 30);
const ratingLimiter = createLimiter(15 * 60 * 1000, 8);
const feedbackLimiter = createLimiter(15 * 60 * 1000, 6);
const passwordResetLimiter = createLimiter(15 * 60 * 1000, 5);

module.exports = {
  authLimiter,
  checkoutLimiter,
  trackOrderLimiter,
  verifyLimiter,
  ratingLimiter,
  feedbackLimiter,
  passwordResetLimiter,
};
