const jwt = require('jsonwebtoken');
const { createHash, randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Doctor = require('../models/Doctor');

const issuer = 'healthsync-pro';
const audience = 'healthsync-api';
const accessSeconds = 15 * 60;
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const sessionSchema = new mongoose.Schema({
  _id: String,
  accountId: { type: String, required: true, index: true },
  claims: mongoose.Schema.Types.Mixed,
  refreshHash: { type: String, required: true, unique: true },
  authenticatedAt: Date,
  expiresAt: { type: Date, expires: 0 }
});
const Session = mongoose.model('AuthSession', sessionSchema);
const opaqueToken = () => randomBytes(32).toString('hex');
const hash = (token) => createHash('sha256').update(token).digest('hex');
const validOpaque = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

function getSigningSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32 ||
      /^(?:your[-_]|change[-_]|replace[-_])/.test(secret)) {
    throw new Error('JWT_SECRET must be at least 32 bytes');
  }
  return secret;
}

function activeSession(filter) {
  return { ...filter, expiresAt: { $gt: new Date() } };
}

async function accountClaims(session) {
  const { claims, accountId, authenticatedAt } = session;
  const Model = claims.doctorId ? Doctor : User;
  const account = await Model.findById(accountId)
    .select('role email clinicId branchId departmentId assignedDoctorId isActive approvalStatus forceLogoutAt')
    .lean();
  const role = claims.doctorId ? 'doctor' : account?.role;
  if (!account || account.isActive === false || role !== claims.role ||
      (account.forceLogoutAt && account.forceLogoutAt >= authenticatedAt) ||
      (['doctor', 'clinic', 'receptionist', 'clinic_staff', 'staff'].includes(role) &&
       ['pending', 'rejected'].includes(account.approvalStatus))) {
    throw new jwt.JsonWebTokenError('Account or session is unavailable');
  }
  return {
    ...claims,
    userId: claims.doctorId ? undefined : accountId,
    doctorId: claims.doctorId ? accountId : undefined,
    role,
    email: account.email,
    clinicId: account.clinicId?.toString() || null,
    branchId: account.branchId?.toString() || null,
    departmentId: account.departmentId?.toString(),
    assignedDoctorId: account.assignedDoctorId?.toString()
  };
}

function issueAccess(session, claims) {
  return jwt.sign({ ...claims, sid: session._id, type: 'access' }, getSigningSecret(), {
    algorithm: 'HS256', issuer, audience, subject: session.accountId,
    expiresIn: accessSeconds, jwtid: opaqueToken()
  });
}

async function createSession(claims, authenticatedAt) {
  const session = {
    _id: opaqueToken(), accountId: String(claims.doctorId || claims.userId), claims,
    authenticatedAt, expiresAt: new Date(Date.now() + sessionMs)
  };
  const token = issueAccess(session, await accountClaims(session));
  const refreshToken = opaqueToken();
  await Session.create({ ...session, refreshHash: hash(refreshToken) });
  return { token, refreshToken };
}

async function verifyAccessToken(token) {
  const decoded = jwt.verify(token, getSigningSecret(), { algorithms: ['HS256'], issuer, audience });
  if (decoded.type !== 'access' || !validOpaque(decoded.sid) || !decoded.sub || !decoded.exp) {
    throw new jwt.JsonWebTokenError('Invalid access token');
  }
  const session = await Session.findOne(activeSession({ _id: decoded.sid, accountId: decoded.sub })).lean();
  if (!session) throw new jwt.JsonWebTokenError('Session expired or revoked');
  return { ...decoded, ...await accountClaims(session) };
}

async function refreshTokens(refreshToken) {
  if (!validOpaque(refreshToken)) return null;
  const filter = activeSession({ refreshHash: hash(refreshToken) });
  const session = await Session.findOne(filter).lean();
  if (!session) return null;

  const token = issueAccess(session, await accountClaims(session));
  const replacement = opaqueToken();
  const result = await Session.updateOne(filter, { $set: { refreshHash: hash(replacement) } });
  if (!result.modifiedCount) return null;
  return { token, accessToken: token, refreshToken: replacement, expiresIn: accessSeconds * 1000 };
}

async function logout(token, refreshToken) {
  let filter;
  if (token) {
    try {
      const claims = await verifyAccessToken(token);
      filter = { _id: claims.sid, accountId: claims.sub };
    } catch (error) {
      if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    }
  }
  if (!filter && validOpaque(refreshToken)) filter = { refreshHash: hash(refreshToken) };
  if (filter) await Session.deleteOne(filter);
}

async function revokeAllUserTokens(accountId) {
  await Session.deleteMany({ accountId: String(accountId) });
}

function getActiveSessions(accountId) {
  return Session.find(activeSession({ accountId: String(accountId) }))
    .select('authenticatedAt expiresAt').lean();
}

module.exports = {
  getSigningSecret, createSession, verifyAccessToken, refreshTokens,
  logout, revokeAllUserTokens, getActiveSessions
};
