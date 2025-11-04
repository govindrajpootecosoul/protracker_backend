const ActivityLog = require('../models/ActivityLog');

// Activity logging middleware
async function logActivity(req, res, next) {
  // Store original json method
  const originalJson = res.json.bind(res);

  // Override json method to log after response
  res.json = function (data) {
    // Log activity asynchronously (don't block response)
    logActivityAsync(req, data).catch(() => {
      // Silently fail if logging fails
    });

    // Call original json method
    return originalJson(data);
  };

  next();
}

async function logActivityAsync(req, responseData) {
  try {
    // Only log successful operations (2xx status codes)
    if (!responseData.success) {
      return;
    }

    // Skip logging for simple reads to keep activity signal clean
    if (req.method === 'GET') {
      return;
    }

    // Skip logging for health checks and certain endpoints
    const skipPaths = ['/health', '/api/auth/login', '/api/auth/refresh-token'];
    if (skipPaths.some((path) => req.path.includes(path))) {
      return;
    }

    // Determine action type from method and path
    const urlPath = req.originalUrl || req.path || '';
    const action = determineAction(req.method, urlPath);

    // Get user info if available
    const userId = req.user?.userId || null;
    const userEmail = req.user?.email || null;

    // Get resource ID from params or body
    const resourceId =
      req.params.id ||
      req.params.brandId ||
      req.params.projectId ||
      req.params.taskId ||
      req.body.brandId ||
      req.body.projectId ||
      req.body.taskId ||
      null;

    // Create activity log entry
    await ActivityLog.create({
      userId,
      userEmail,
      action,
      method: req.method,
      path: urlPath,
      resourceId,
      ipAddress: req.ip || req.connection.remoteAddress,
      userAgent: req.get('user-agent'),
      timestamp: new Date(),
    });
  } catch (error) {
    // Silently fail - don't break the request
  }
}

function determineAction(method, path) {
  if (path.includes('/brands')) {
    if (method === 'POST') return 'brand_created';
    if (method === 'PUT') return 'brand_updated';
    if (method === 'DELETE') return 'brand_deleted';
    if (path.includes('/members')) {
      if (method === 'POST') return 'brand_member_added';
      if (method === 'DELETE') return 'brand_member_removed';
    }
    return 'brand_viewed';
  }

  if (path.includes('/projects')) {
    if (method === 'POST') return 'project_created';
    if (method === 'PUT') return 'project_updated';
    if (method === 'DELETE') return 'project_deleted';
    return 'project_viewed';
  }

  if (path.includes('/tasks')) {
    if (method === 'POST') return 'task_created';
    if (method === 'PUT') {
      if (path.includes('/status')) return 'task_status_updated';
      if (path.includes('/assign')) return 'task_assigned';
      return 'task_updated';
    }
    if (method === 'DELETE') return 'task_deleted';
    if (path.includes('/comments')) return 'task_comment_added';
    return 'task_viewed';
  }

  if (path.includes('/auth')) {
    if (method === 'POST' && path.includes('/register')) return 'user_registered';
    if (method === 'POST' && path.includes('/login')) return 'user_logged_in';
    if (method === 'POST' && path.includes('/invite')) return 'user_invited';
    return 'auth_action';
  }

  return 'unknown_action';
}

module.exports = {
  logActivity,
};

