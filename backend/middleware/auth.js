const authenticate = require('./authMiddleware');

const verifyTokenWithRole = (roles = []) => {
  const middleware = authenticate(roles);
  return (req, res, next) => middleware(req, res, () => {
    // Existing routes using this adapter read userId for both account types.
    req.user.userId ??= req.user.doctorId;
    next();
  });
};

module.exports = {
  verifyToken: verifyTokenWithRole(),
  verifyTokenWithRole
};
