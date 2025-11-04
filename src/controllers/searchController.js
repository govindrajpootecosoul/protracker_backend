const Brand = require('../models/Brand');
const Project = require('../models/Project');
const Task = require('../models/Task');

// Helper function for pagination
function getPaginationParams(req) {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

// Helper to build role-based queries
function buildBrandQuery(user) {
  if (user.role === 'admin') return {};
  return {
    $or: [{ createdBy: user.userId }, { members: user.userId }],
  };
}

function buildProjectQuery(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'external') {
    return { _id: { $in: user.accessibleProjects || [] } };
  }
  return {
    $or: [
      { createdBy: user.userId },
      { assignedMembers: user.userId },
      { _id: { $in: user.accessibleProjects || [] } },
    ],
  };
}

function buildTaskQuery(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'external') {
    return { projectId: { $in: user.accessibleProjects || [] } };
  }
  return {
    $or: [
      { createdBy: user.userId },
      { assignedTo: user.userId },
      { projectId: { $in: user.accessibleProjects || [] } },
    ],
  };
}

async function searchAll(req, res) {
  try {
    const { q, type } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }

    const searchRegex = new RegExp(q.trim(), 'i');
    const { page, limit, skip } = getPaginationParams(req);

    const results = {
      brands: [],
      projects: [],
      tasks: [],
    };

    // Search brands
    if (!type || type === 'brands') {
      const brandQuery = {
        ...buildBrandQuery(req.user),
        $or: [{ name: searchRegex }, { description: searchRegex }],
      };
      results.brands = await Brand.find(brandQuery)
        .populate('createdBy', 'name email')
        .select('name description logo status createdAt')
        .limit(limit)
        .lean();
    }

    // Search projects
    if (!type || type === 'projects') {
      const projectQuery = {
        ...buildProjectQuery(req.user),
        $or: [{ name: searchRegex }, { description: searchRegex }],
      };
      results.projects = await Project.find(projectQuery)
        .populate('createdBy', 'name email')
        .populate('brandId', 'name logo')
        .select('name description brandId status progress createdAt')
        .limit(limit)
        .lean();
    }

    // Search tasks
    if (!type || type === 'tasks') {
      const taskQuery = {
        ...buildTaskQuery(req.user),
        $or: [{ title: searchRegex }, { description: searchRegex }],
      };
      results.tasks = await Task.find(taskQuery)
        .populate('createdBy', 'name email')
        .populate('assignedTo', 'name email')
        .populate('projectId', 'name')
        .select('title description projectId status priority dueDate createdAt')
        .limit(limit)
        .lean();
    }

    const totalResults = results.brands.length + results.projects.length + results.tasks.length;

    return res.json({
      success: true,
      message: 'Search completed',
      data: results,
      pagination: {
        currentPage: page,
        itemsPerPage: limit,
        totalResults,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Search failed' });
  }
}

async function searchBrands(req, res) {
  try {
    const { q } = req.query;
    const { page, limit, skip } = getPaginationParams(req);

    if (!q || q.trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }

    const searchRegex = new RegExp(q.trim(), 'i');
    const query = {
      ...buildBrandQuery(req.user),
      $or: [{ name: searchRegex }, { description: searchRegex }],
    };

    const [brands, total] = await Promise.all([
      Brand.find(query)
        .populate('createdBy', 'name email')
        .populate('members', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Brand.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Brand search completed',
      data: brands,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Brand search failed' });
  }
}

async function searchProjects(req, res) {
  try {
    const { q } = req.query;
    const { page, limit, skip } = getPaginationParams(req);

    if (!q || q.trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }

    const searchRegex = new RegExp(q.trim(), 'i');
    const query = {
      ...buildProjectQuery(req.user),
      $or: [{ name: searchRegex }, { description: searchRegex }],
    };

    const [projects, total] = await Promise.all([
      Project.find(query)
        .populate('createdBy', 'name email')
        .populate('brandId', 'name logo')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Project.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Project search completed',
      data: projects,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Project search failed' });
  }
}

async function searchTasks(req, res) {
  try {
    const { q } = req.query;
    const { page, limit, skip } = getPaginationParams(req);

    if (!q || q.trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }

    const searchRegex = new RegExp(q.trim(), 'i');
    const query = {
      ...buildTaskQuery(req.user),
      $or: [{ title: searchRegex }, { description: searchRegex }],
    };

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate('createdBy', 'name email')
        .populate('assignedTo', 'name email')
        .populate('projectId', 'name brandId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Task search completed',
      data: tasks,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Task search failed' });
  }
}

module.exports = {
  searchAll,
  searchBrands,
  searchProjects,
  searchTasks,
};

