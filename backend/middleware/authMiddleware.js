const { JsonWebTokenError, TokenExpiredError } = require('jsonwebtoken');
const sessions = require('../services/jwtTokenService');

const auth = (roles = []) => {
  const allowedRoles = typeof roles === 'string' ? [roles] : roles;

  return async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.status(401).json({ code: 'NO_TOKEN', message: 'Authentication required' });

    let claims;
    try {
      claims = await sessions.verifyAccessToken(token);
    } catch (error) {
      if (error instanceof TokenExpiredError) {
        return res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Access token expired' });
      }
      if (error instanceof JsonWebTokenError) {
        return res.status(401).json({ code: 'INVALID_TOKEN', message: 'Invalid or revoked session' });
      }
      console.error('Session validation unavailable', error.name);
      return res.status(503).json({ message: 'Authentication temporarily unavailable' });
    }

    if (allowedRoles.length && !allowedRoles.includes(claims.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }
    req.user = { ...claims, id: claims.sub };
    req.token = token;
    return next();
  };
};

const protect = auth();
const authorize = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  if (roles.length && !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Access denied' });
  }
  return next();
};

module.exports = auth;
module.exports.auth = auth;
module.exports.protect = protect;
module.exports.authorize = authorize;
