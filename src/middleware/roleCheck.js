const Project = require('../models/Project');
const Task = require('../models/Task');

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ success: false, message: 'Unauthorized' });
  if (req.user.role !== 'admin' && req.user.role !== 'superadmin') return res.status(403).json({ success: false, message: 'Admin only' });
  return next();
}

function requireUserOrAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ success: false, message: 'Unauthorized' });
  if (req.user.role === 'user' || req.user.role === 'admin' || req.user.role === 'superadmin') return next();
  return res.status(403).json({ success: false, message: 'Insufficient role' });
}

async function checkProjectAccess(req, res, next) {
  try {
    const projectId = req.params.id || req.params.projectId || req.body.projectId;
    if (!projectId) return res.status(400).json({ success: false, message: 'Project id required' });

    if (req.user.role === 'admin') return next();

    // external users must have explicit access; users must be assigned or creator
    const project = await Project.findById(projectId).select('createdBy assignedMembers');
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });

    const userId = req.user.userId;
    const isCreator = project.createdBy?.toString() === userId;
    const isAssigned = project.assignedMembers?.some((id) => id.toString() === userId);
    const hasAccessible = Array.isArray(req.user.accessibleProjects)
      && req.user.accessibleProjects.includes(projectId.toString());

    if (isCreator || isAssigned || hasAccessible) return next();
    return res.status(403).json({ success: false, message: 'No access to project' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Access check failed' });
  }
}

async function checkTaskPermission(req, res, next) {
  try {
    const taskId = req.params.id || req.body.taskId;
    if (!taskId) return res.status(400).json({ success: false, message: 'Task id required' });

    if (req.user.role === 'admin') return next();

    const task = await Task.findById(taskId).select('createdBy assignedTo projectId');
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    const userId = req.user.userId;
    const isCreator = task.createdBy?.toString() === userId;
    const isAssignee = task.assignedTo?.toString() === userId;

    if (isCreator || isAssignee) return next();

    // fallback: if user has project-level access
    const projectId = task.projectId?.toString();
    if (Array.isArray(req.user.accessibleProjects) && req.user.accessibleProjects.includes(projectId)) {
      return next();
    }

    return res.status(403).json({ success: false, message: 'No permission for task' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Permission check failed' });
  }
}

module.exports = {
  requireAdmin,
  requireUserOrAdmin,
  checkProjectAccess,
  checkTaskPermission,
  requireSuperadmin: function (req, res, next) {
    if (!req.user) return res.status(401).json({ success: false, message: 'Unauthorized' });
    if (req.user.role !== 'superadmin') return res.status(403).json({ success: false, message: 'Superadmin only' });
    return next();
  },
};


