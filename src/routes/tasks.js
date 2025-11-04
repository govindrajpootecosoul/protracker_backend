const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const taskController = require('../controllers/taskController');

const router = Router();

// All task routes require authentication  
router.use(auth.requireAuth);

// Validation rules
const taskValidation = [
  body('title').isLength({ min: 2, max: 200 }).withMessage('Title must be 2-200 characters'),
  body('description').optional().isLength({ max: 5000 }).withMessage('Description max 5000 characters'),
  body('projectId').isMongoId().withMessage('Valid project ID required'),
];

// Routes
router.get('/project/:projectId', taskController.getTasksByProject);
router.get('/my-tasks', taskController.getMyTasks);
router.get('/assigned-by-me', taskController.getAssignedByMe);
router.get('/status/:status', taskController.getTasksByStatus);
router.get('/:id', taskController.getTaskById);
router.post('/', roleCheck.requireUserOrAdmin, taskValidation, taskController.createTask);
router.put('/:id', taskController.updateTask);
router.delete('/:id', taskController.deleteTask);
router.put('/:id/status', body('status').notEmpty(), taskController.updateTaskStatus);
router.put('/:id/assign', body('assignedTo').optional().isMongoId(), taskController.assignTask);
router.post('/:id/comments', body('text').isLength({ min: 1, max: 2000 }), taskController.addTaskComment);
router.post('/:id/links', roleCheck.requireUserOrAdmin, taskController.addTaskLink);
router.post('/bulk-update', roleCheck.requireUserOrAdmin, taskController.bulkUpdateTasks);
router.post('/send-email', taskController.sendTasksEmail);

module.exports = router;
