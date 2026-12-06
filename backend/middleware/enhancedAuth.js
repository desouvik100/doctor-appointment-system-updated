const { JsonWebTokenError } = require('jsonwebtoken');
const sessions = require('../services/jwtTokenService');
const auth = require('./authMiddleware');

const verifyAccessToken = auth();
const verifyTokenWithRole = auth;

const optionalAuth = async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  try {
    const claims = token && await sessions.verifyAccessToken(token);
    req.user = claims ? { ...claims, id: claims.sub } : null;
  } catch {
    req.user = null;
  }
  next();
};

const handleTokenRefresh = async (req, res) => {
  try {
    const result = await sessions.refreshTokens(req.body?.refreshToken);
    if (result) return res.json({ success: true, ...result });
  } catch (error) {
    if (!(error instanceof JsonWebTokenError)) {
      return res.status(503).json({ message: 'Authentication temporarily unavailable' });
    }
  }
  return res.status(401).json({ code: 'REFRESH_FAILED', message: 'Please sign in again' });
};

const handleLogout = async (req, res) => {
  try {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    await sessions.logout(token, req.body?.refreshToken);
    return res.sendStatus(204);
  } catch {
    return res.status(503).json({ message: 'Could not revoke your session' });
  }
};

const handleLogoutAll = async (req, res) => {
  try {
    await sessions.revokeAllUserTokens(req.user.id);
    return res.sendStatus(204);
  } catch {
    return res.status(503).json({ message: 'Could not revoke your sessions' });
  }
};

const handleGetSessions = async (req, res) => {
  try {
    return res.json({ success: true, sessions: await sessions.getActiveSessions(req.user.id) });
  } catch {
    return res.status(503).json({ message: 'Could not load sessions' });
  }
};

module.exports = {
  verifyAccessToken, verifyTokenWithRole, optionalAuth, handleTokenRefresh,
  handleLogout, handleLogoutAll, handleGetSessions
};
