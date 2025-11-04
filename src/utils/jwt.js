const jwt = require('jsonwebtoken');
const { jwt: jwtCfg } = require('../config/auth');

function signAccessToken(payload) {
  return jwt.sign(payload, jwtCfg.secret, { expiresIn: jwtCfg.expiresIn });
}

function signRefreshToken(payload) {
  return jwt.sign(payload, jwtCfg.refreshSecret, { expiresIn: jwtCfg.refreshExpiresIn });
}

function verifyAccessToken(token) {
  return jwt.verify(token, jwtCfg.secret);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, jwtCfg.refreshSecret);
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
};


