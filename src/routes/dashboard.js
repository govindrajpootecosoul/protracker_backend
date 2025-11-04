const { Router } = require('express');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const dashboardController = require('../controllers/dashboardController');

const router = Router();

// All dashboard routes require authentication
router.use(auth.requireAuth);

// Routes
router.get('/stats', dashboardController.getDashboardStats);
router.get('/task-trends', dashboardController.getTasksByStatusStats);
router.get('/progress-trends', dashboardController.getProgressTrends);
router.get('/team-performance', roleCheck.requireAdmin, dashboardController.getTeamPerformance);
router.get('/recent-activity', dashboardController.getRecentActivity);

module.exports = router;

