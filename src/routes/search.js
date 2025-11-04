const { Router } = require('express');
const auth = require('../middleware/auth');
const searchController = require('../controllers/searchController');

const router = Router();

// All search routes require authentication
router.use(auth.requireAuth);

// Search routes
router.get('/', searchController.searchAll);
router.get('/brands', searchController.searchBrands);
router.get('/projects', searchController.searchProjects);
router.get('/tasks', searchController.searchTasks);

module.exports = router;

