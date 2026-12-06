

const express = require('express');
const router = express.Router();
const {
  verifyAccessToken,
  handleTokenRefresh,
  handleLogout,
  handleLogoutAll,
  handleGetSessions
} = require('../middleware/enhancedAuth');

const { loginLimiter } = require('../middleware/rateLimiter');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/refresh', loginLimiter, handleTokenRefresh);

router.post('/logout', handleLogout);

router.post('/logout-all', verifyAccessToken, handleLogoutAll);

router.get('/sessions', verifyAccessToken, handleGetSessions);

router.post('/validate', verifyAccessToken, (req, res) => {
  res.json({ 
    success: true,
    valid: true,
    user: { 
      id: req.user.id,
      role: req.user.role,
     email: req.user.email,
      clinicId: req.user.clinicId
    }
  });
});

module.exports = router;
