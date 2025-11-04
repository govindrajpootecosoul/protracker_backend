const { verifyAccessToken } = require('../utils/jwt');
const User = require('../models/User');

function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.substring(7)
      : null;
    if (!token) {
      return res.status(401).json({ success: false, message: 'Missing token' });
    }
    const decoded = verifyAccessToken(token);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

async function requireAuth(req, res, next) {
  if (!req.user) {
    return verifyToken(req, res, async () => {
      try {
        // Ensure user still exists and is active
        const user = await User.findById(req.user.userId).select('_id isActive role');
        if (!user || !user.isActive) {
          return res.status(401).json({ success: false, message: 'User inactive or not found' });
        }
        req.authUser = user;
        return next();
      } catch (e) {
        return res.status(500).json({ success: false, message: 'Auth check failed' });
      }
    });
  }
  try {
    const user = await User.findById(req.user.userId).select('_id isActive role');
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, message: 'User inactive or not found' });
    }
    req.authUser = user;
    return next();
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Auth check failed' });
  }
}

module.exports = {
  verifyToken,
  requireAuth,
};


