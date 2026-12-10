const jwt = require('jsonwebtoken');

const audience = 'memoriee-guest';

const signGuestSession = (code, guestName) => jwt.sign(
  { eventId: code.eventId, guestName },
  process.env.JWT_SECRET,
  { audience, subject: code.id, expiresIn: '7d' },
);

const requireGuestSession = (req, res, next) => {
  try {
    const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    const session = jwt.verify(token, process.env.JWT_SECRET, { audience });
    if (session.eventId !== req.params.eventId) {
      return res.status(401).json({ error: 'Введите код этого события' });
    }
    req.guestSession = session;
  } catch {
    return res.status(401).json({ error: 'Сессия завершена. Введите код ещё раз' });
  }
  next();
};

module.exports = { signGuestSession, requireGuestSession };
