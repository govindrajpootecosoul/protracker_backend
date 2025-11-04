const Brand = require('../models/Brand');
const Project = require('../models/Project');
const Task = require('../models/Task');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

// Helper function for role-based query building
function buildTaskQueryForUser(user) {
  if (user.role === 'admin') {
    return {};
  }

  if (user.role === 'external') {
    return {
      projectId: { $in: user.accessibleProjects || [] },
    };
  }

  // Regular users
  return {
    $or: [
      { createdBy: user.userId },
      { assignedTo: user.userId },
      { projectId: { $in: user.accessibleProjects || [] } },
    ],
  };
}

function buildProjectQueryForUser(user) {
  if (user.role === 'admin') {
    return {};
  }

  if (user.role === 'external') {
    return {
      _id: { $in: user.accessibleProjects || [] },
    };
  }

  return {
    $or: [
      { createdBy: user.userId },
      { assignedMembers: user.userId },
      { _id: { $in: user.accessibleProjects || [] } },
    ],
  };
}

function buildBrandQueryForUser(user) {
  if (user.role === 'admin') {
    return {};
  }

  return {
    $or: [
      { createdBy: user.userId },
      { members: user.userId },
    ],
  };
}

async function getDashboardStats(req, res) {
  try {
    const { company, department, employee } = req.query;
    
    // Fetch full user data including company and department
    const fullUser = await User.findById(req.user.userId).select('company department role accessibleProjects').lean();
    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    // Build base queries based on role and filters
    let brandQuery = {};
    let projectQuery = {};
    let taskQuery = {};

    // Helper to build case-insensitive exact match (trim whitespace)
    const ciEq = (value) => ({ $regex: `^\\s*${String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, $options: 'i' });

    if (fullUser.role === 'superadmin') {
      // Superadmin: by default show all, but can filter by company, department, employee
      // For brands and projects: filter by company/department if provided
      if (company) brandQuery.company = ciEq(company);
      if (department) brandQuery.department = ciEq(department);
      if (company) projectQuery.company = ciEq(company);
      if (department) projectQuery.department = ciEq(department);
      
      // For tasks: filter by projects if company/department specified, then by employee if specified
      if (company || department) {
        const filteredProjects = await Project.find({
          ...(company && { company: ciEq(company) }),
          ...(department && { department: ciEq(department) }),
        }).select('_id').lean();
        if (filteredProjects.length > 0) {
          taskQuery.projectId = { $in: filteredProjects.map(p => p._id) };
        } else {
          taskQuery.projectId = { $in: [] }; // No matching projects
        }
      }
      // Employee filter only applies to tasks (for tasks assigned to that employee)
      if (employee) {
        if (taskQuery.projectId) {
          // If project filter exists, combine with employee
          taskQuery = { ...taskQuery, assignedTo: employee };
        } else {
          taskQuery.assignedTo = employee;
        }
      }
    } else if (fullUser.role === 'admin') {
      // Admin: default to their company/department, can filter by employee
      if (fullUser.company) brandQuery.company = ciEq(fullUser.company);
      if (fullUser.department) brandQuery.department = ciEq(fullUser.department);
      if (fullUser.company) projectQuery.company = ciEq(fullUser.company);
      if (fullUser.department) projectQuery.department = ciEq(fullUser.department);
      
      // Get projects matching admin's company/department to filter tasks
      const adminProjects = await Project.find({
        ...(fullUser.company ? { company: ciEq(fullUser.company) } : {}),
        ...(fullUser.department ? { department: ciEq(fullUser.department) } : {}),
      }).select('_id').lean();
      
      if (adminProjects.length > 0) {
        taskQuery.projectId = { $in: adminProjects.map(p => p._id) };
        if (employee) {
          taskQuery.assignedTo = employee;
        }
      } else {
        taskQuery.projectId = { $in: [] }; // No matching projects
      }
    } else {
      // User: only their department for brands/projects, only their own tasks for in-progress
      if (fullUser.department) {
        brandQuery.department = ciEq(fullUser.department);
        projectQuery.department = ciEq(fullUser.department);
        
        // Get projects in user's department for task filtering
        const userProjects = await Project.find({ department: ciEq(fullUser.department) }).select('_id').lean();
        if (userProjects.length > 0) {
          taskQuery.projectId = { $in: userProjects.map(p => p._id) };
          // Users only see their own assigned tasks
          taskQuery.assignedTo = req.user.userId;
        } else {
          taskQuery.projectId = { $in: [] };
        }
      } else {
        // No department assigned, only own tasks
        taskQuery.assignedTo = req.user.userId;
      }
    }

    // Debug: log queries used for counts
    try {
      console.log('📊 Dashboard filters:', { company, department, employee, role: fullUser.role });
      console.log('📊 Brand query (pre-count):', JSON.stringify(brandQuery));
      console.log('📊 Project query (pre-count):', JSON.stringify(projectQuery));
      console.log('📊 Task query (pre-count):', JSON.stringify(taskQuery));
    } catch (e) {
      // no-op
    }

    const [
      totalBrands,
      totalProjects,
      totalTasks,
      inProgressTasks,
    ] = await Promise.all([
      Brand.countDocuments(brandQuery),
      Project.countDocuments(projectQuery),
      Task.countDocuments(taskQuery),
      Task.countDocuments({ ...taskQuery, status: 'in-progress' }),
    ]);

    return res.json({
      success: true,
      message: 'Dashboard statistics retrieved',
      data: {
        brands: {
          total: totalBrands,
        },
        projects: {
          total: totalProjects,
        },
        tasks: {
          total: totalTasks,
          inProgress: inProgressTasks,
        },
      },
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve dashboard statistics', error: error.message });
  }
}

async function getTasksByStatusStats(req, res) {
  try {
    const user = await User.findById(req.user.userId).select('accessibleProjects role');
    const taskQuery = buildTaskQueryForUser(user);

    const statusCounts = await Task.aggregate([
      { $match: taskQuery },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    const priorityCounts = await Task.aggregate([
      { $match: taskQuery },
      { $group: { _id: '$priority', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    // Global (all) distributions for dashboards that need org-wide view
    const statusCountsAll = await Task.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
    const priorityCountsAll = await Task.aggregate([
      { $group: { _id: '$priority', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    return res.json({
      success: true,
      message: 'Task status distribution retrieved',
      data: {
        byStatus: statusCounts.reduce((acc, item) => {
          acc[item._id || 'unknown'] = item.count;
          return acc;
        }, {}),
        byPriority: priorityCounts.reduce((acc, item) => {
          acc[item._id || 'unknown'] = item.count;
          return acc;
        }, {}),
        byStatusAll: statusCountsAll.reduce((acc, item) => {
          acc[item._id || 'unknown'] = item.count;
          return acc;
        }, {}),
        byPriorityAll: priorityCountsAll.reduce((acc, item) => {
          acc[item._id || 'unknown'] = item.count;
          return acc;
        }, {}),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve task statistics' });
  }
}

async function getProgressTrends(req, res) {
  try {
    const { days = 30 } = req.query;
    const user = await User.findById(req.user.userId).select('accessibleProjects role');
    const projectQuery = buildProjectQueryForUser(user);

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));

    // Get projects with their completion trends
    const projects = await Project.find({
      ...projectQuery,
      updatedAt: { $gte: startDate },
    })
      .select('name progress updatedAt')
      .sort({ updatedAt: -1 })
      .limit(10)
      .lean();

    // Get task completion trends (scoped)
    const taskTrends = await Task.aggregate([
      {
        $match: {
          ...buildTaskQueryForUser(user),
          status: 'completed',
          completedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$completedAt' },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Global task completion trends (all projects/users)
    const taskTrendsAll = await Task.aggregate([
      {
        $match: {
          status: 'completed',
          completedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$completedAt' },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return res.json({
      success: true,
      message: 'Progress trends retrieved',
      data: {
        projects,
        taskCompletionTrends: taskTrends,
        taskCompletionTrendsAll: taskTrendsAll,
        period: `${days} days`,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve progress trends' });
  }
}

async function getTeamPerformance(req, res) {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin only' });
    }

    const teamStats = await Task.aggregate([
      {
        $match: {
          assignedTo: { $exists: true, $ne: null },
          status: 'completed',
        },
      },
      {
        $group: {
          _id: '$assignedTo',
          totalTasks: { $sum: 1 },
          totalEstimatedHours: { $sum: '$estimatedHours' },
          totalActualHours: { $sum: '$actualHours' },
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: '$user' },
      {
        $project: {
          userId: '$_id',
          userName: '$user.name',
          userEmail: '$user.email',
          totalTasks: 1,
          totalEstimatedHours: 1,
          totalActualHours: 1,
          efficiency: {
            $cond: {
              if: { $eq: ['$totalEstimatedHours', 0] },
              then: null,
              else: {
                $multiply: [
                  { $divide: ['$totalEstimatedHours', '$totalActualHours'] },
                  100,
                ],
              },
            },
          },
        },
      },
      { $sort: { totalTasks: -1 } },
      { $limit: 20 },
    ]);

    return res.json({
      success: true,
      message: 'Team performance data retrieved',
      data: teamStats,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve team performance' });
  }
}

function inferEntityFromPath(path) {
  if (!path) return 'unknown';
  if (path.includes('/brands')) return 'brand';
  if (path.includes('/projects')) return 'project';
  if (path.includes('/tasks')) return 'task';
  if (path.includes('/auth')) return 'auth';
  return 'unknown';
}

function inferEntityFromAction(action) {
  if (!action) return 'unknown';
  if (action.startsWith('brand_')) return 'brand';
  if (action.startsWith('project_')) return 'project';
  if (action.startsWith('task_')) return 'task';
  if (action.startsWith('user_') || action.startsWith('auth_')) return 'auth';
  return 'unknown';
}

async function getRecentActivity(req, res) {
  try {
    const user = await User.findById(req.user.userId).select('role accessibleProjects');

    const match = {};
    if (user.role !== 'admin') {
      match.$or = [
        { userId: req.user.userId },
        { resourceId: { $in: user.accessibleProjects || [] } },
      ];
    }

    const raw = await ActivityLog.find(match)
      .select('action method path resourceId timestamp userId userEmail')
      .populate('userId', 'name email')
      .sort({ timestamp: -1 })
      .limit(15)
      .lean();

    const filtered = raw.filter((l) => !String(l.action || '').endsWith('_viewed'));

    const logs = filtered.map((l) => ({
      action: l.action,
      method: l.method,
      path: l.path,
      entity: inferEntityFromAction(l.action) || inferEntityFromPath(l.path),
      entityId: l.resourceId || null,
      at: l.timestamp,
      user: l.userId ? { name: l.userId.name, email: l.userId.email } : (l.userEmail ? { name: null, email: l.userEmail } : null),
    }));

    return res.json({ success: true, message: 'Recent activity', data: logs });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve activity' });
  }
}

module.exports = {
  getDashboardStats,
  getTasksByStatusStats,
  getProgressTrends,
  getTeamPerformance,
  getRecentActivity,
};

