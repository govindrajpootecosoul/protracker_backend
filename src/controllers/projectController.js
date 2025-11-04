const Project = require('../models/Project');
const Task = require('../models/Task');
const Brand = require('../models/Brand');
const User = require('../models/User');
const mongoose = require('mongoose');
const { sendEmail } = require('../utils/sendEmail');

// Helper function for pagination
function getPaginationParams(req) {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

// Helper function for role-based filtering
async function buildProjectQuery(user, brandId = null) {
  const baseQuery = brandId ? { brandId } : {};

  if (user.role === 'admin' || user.role === 'superadmin') {
    return baseQuery;
  }

  // Fetch full user with accessibleBrands and accessibleProjects
  const fullUser = await User.findById(user.userId).select('company department accessibleBrands accessibleProjects').lean();
  if (!fullUser) {
    return baseQuery;
  }

  // Users see projects they created, are assigned to, or have explicit access
  // External users: Check brand-level access first, then project-level access
  if (user.role === 'external') {
    const accessibleProjects = fullUser.accessibleProjects || [];
    const accessibleBrands = fullUser.accessibleBrands || [];
    
    // If brandId is provided, check if user has access to this brand
    if (brandId) {
      const hasBrandAccess = accessibleBrands.some(bid => bid.toString() === brandId.toString());
      if (hasBrandAccess) {
        // User has brand-level access - show all projects in this brand
        return baseQuery;
      }
      // No brand access - check if specific projects in this brand are accessible
      return {
        ...baseQuery,
        _id: { $in: accessibleProjects },
      };
    }
    
    // No brandId filter - show projects from accessible brands OR accessible projects
    const orConditions = [];
    
    // Add projects from accessible brands
    if (accessibleBrands.length > 0) {
      orConditions.push({ brandId: { $in: accessibleBrands.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id) } });
    }
    
    // Add specific accessible projects (if not already covered by brand access)
    if (accessibleProjects.length > 0) {
      orConditions.push({ _id: { $in: accessibleProjects.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id) } });
    }
    
    if (orConditions.length === 0) {
      // No access at all
      return { _id: { $in: [] } }; // Return empty query
    }
    
    if (orConditions.length === 1) {
      return orConditions[0];
    }
    
    return { $or: orConditions };
  }

  // Helper: case-insensitive exact, trim surrounding whitespace
  const ciEq = (value) => ({ $regex: `^\\s*${String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, $options: 'i' });

  const userCompany = fullUser.company;
  const userDepartment = fullUser.department;
  const accessibleProjects = fullUser.accessibleProjects || [];
  const accessibleBrands = fullUser.accessibleBrands || [];

  // Build query: Regular users see projects they created, are assigned to, have explicit access,
  // OR projects from same company/department, OR projects from accessible brands
  const orConditions = [
    { createdBy: user.userId },
    { assignedMembers: user.userId },
  ];

  // If brandId is provided, check brand-level access
  if (brandId) {
    const hasBrandAccess = accessibleBrands.some(bid => bid.toString() === brandId.toString());
    if (hasBrandAccess) {
      // User has brand-level access - show all projects in this brand
      return baseQuery;
    }
    // No brand access - check specific projects in this brand
    const projectsInBrand = accessibleProjects.filter(pid => {
      // We need to check if project belongs to this brand
      // For now, just include all accessible projects - will be filtered by baseQuery
      return true;
    });
    if (projectsInBrand.length > 0) {
      orConditions.push({ _id: { $in: accessibleProjects.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id) } });
    }
  } else {
    // No brandId filter - include accessible projects and accessible brands
    if (accessibleProjects.length > 0) {
      orConditions.push({ _id: { $in: accessibleProjects.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id) } });
    }
    
    // Add projects from accessible brands
    if (accessibleBrands.length > 0) {
      orConditions.push({ brandId: { $in: accessibleBrands.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id) } });
    }
  }

  // Add company/department match condition if user has company/department
  if (userCompany || userDepartment) {
    const companyDeptFilter = {};
    if (userCompany) {
      companyDeptFilter.company = ciEq(userCompany);
    }
    if (userDepartment) {
      companyDeptFilter.department = ciEq(userDepartment);
    }
    if (Object.keys(companyDeptFilter).length > 0) {
      orConditions.push(companyDeptFilter);
    }
  }

  return {
    ...baseQuery,
    $or: orConditions,
  };
}

async function getProjectsByBrand(req, res) {
  try {
    const { brandId } = req.params;
    const { page, limit, skip } = getPaginationParams(req);

    // Verify brand access
    const brand = await Brand.findById(brandId);
    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      const isCreator = brand.createdBy?.toString() === req.user.userId;
      const isMember = brand.members?.some((m) => m.toString() === req.user.userId);

      // Allow if user's company/department matches brand (aligns with createProject rule)
      let matchesCompanyDept = false;
      try {
        const fullUser = await User.findById(req.user.userId).select('company department').lean();
        matchesCompanyDept = !!(fullUser?.company && fullUser?.department && brand.company === fullUser.company && brand.department === fullUser.department);
      } catch (_) {}

      // Allow if explicitly granted brand access
      let hasExplicitBrand = false;
      try {
        const fullUser2 = await User.findById(req.user.userId).select('accessibleBrands').lean();
        hasExplicitBrand = Array.isArray(fullUser2?.accessibleBrands) && fullUser2.accessibleBrands.some((bid) => bid.toString() === brandId);
      } catch (_) {}

      if (!isCreator && !isMember && !matchesCompanyDept && !hasExplicitBrand) {
        return res.status(403).json({ success: false, message: 'Access denied to brand' });
      }
    }

    const query = await buildProjectQuery(req.user, brandId);

    const [projects, total] = await Promise.all([
      Project.find(query)
        .populate('createdBy', 'name email avatar')
        .populate('assignedMembers', 'name email avatar')
        .populate('brandId', 'name logo')
        .populate('taskCount') // virtual count of tasks
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean({ virtuals: true }),
      Project.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Projects retrieved successfully',
      data: projects,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve projects' });
  }
}

async function getProjectById(req, res) {
  try {
    const { id } = req.params;
    const project = await Project.findById(id)
      .populate('createdBy', 'name email avatar')
      .populate('assignedMembers', 'name email avatar')
      .populate('brandId', 'name logo description company department')
      .lean();

    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Ensure company and department are available from brand if not in project
    if (project.brandId) {
      if (!project.company && project.brandId.company) {
        project.company = project.brandId.company;
      }
      if (!project.department && project.brandId.department) {
        project.department = project.brandId.department;
      }
    }

    // Check access
    if (req.user.role !== 'admin') {
      const isCreator = project.createdBy?._id.toString() === req.user.userId;
      const isAssigned = project.assignedMembers?.some((m) => m._id.toString() === req.user.userId);
      const hasAccessible = (req.user.accessibleProjects || []).includes(project._id.toString());

      if (!isCreator && !isAssigned && !hasAccessible) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    // Recalculate progress live to ensure accuracy
    const [totalTasks, completedTasks] = await Promise.all([
      Task.countDocuments({ projectId: id }),
      Task.countDocuments({ projectId: id, status: 'completed' }),
    ]);

    const freshProgress = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    // Persist progress if different
    if (project.progress !== freshProgress) {
      await Project.updateOne({ _id: id }, { $set: { progress: freshProgress } });
      project.progress = freshProgress;
    }

    // Get tasks for this project
    const tasks = await Task.find({ projectId: id })
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email avatar')
      .select('-comments')
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      success: true,
      message: 'Project retrieved successfully',
      data: { ...project, tasks },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve project' });
  }
}

async function createProject(req, res) {
  try {
    const { name, description, brandId, startDate, endDate, assignedMembers } = req.body;

    // Verify brand access
    const brand = await Brand.findById(brandId);
    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Fetch full user data including company and department
    const fullUser = await User.findById(req.user.userId).select('company department role').lean();
    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    // Admin and Superadmin can create projects in any brand
    if (req.user.role === 'admin' || req.user.role === 'superadmin') {
      // Allow creation
    } else {
      // Users can create projects if:
      // 1. They created the brand
      // 2. They are members of the brand
      // 3. The brand matches their company and department
      const isBrandCreator = brand.createdBy.toString() === req.user.userId;
      const isBrandMember = brand.members.includes(req.user.userId);
      const matchesCompanyDept = fullUser.company && fullUser.department && 
                                  brand.company === fullUser.company && 
                                  brand.department === fullUser.department;

      if (!isBrandCreator && !isBrandMember && !matchesCompanyDept) {
        return res.status(403).json({ success: false, message: 'Permission denied to create project in this brand' });
      }
    }

    // Inherit company and department from brand
    const project = await Project.create({
      name,
      description,
      brandId,
      company: brand.company || null,
      department: brand.department || null,
      startDate,
      endDate,
      createdBy: req.user.userId,
      assignedMembers: assignedMembers || [],
    });

    // Notify assigned members
    if (assignedMembers && assignedMembers.length > 0) {
      const members = await User.find({ _id: { $in: assignedMembers } });
      for (const member of members) {
        await sendEmail({
          to: member.email,
          subject: `You've been assigned to project "${name}"`,
          html: `<p>Hello ${member.name},</p><p>You have been assigned to the project "${name}" in brand "${brand.name}".</p>`,
          text: `You have been assigned to the project "${name}" in brand "${brand.name}".`,
        });
      }
    }

    await project.populate('createdBy', 'name email avatar');
    await project.populate('assignedMembers', 'name email avatar');
    await project.populate('brandId', 'name logo');

    return res.status(201).json({
      success: true,
      message: 'Project created successfully',
      data: project,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to create project' });
  }
}

async function updateProject(req, res) {
  try {
    const { id } = req.params;
    const project = await Project.findById(id);

    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && project.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    const { name, description, startDate, endDate, status, assignedMembers } = req.body;
    if (name) project.name = name;
    if (description !== undefined) project.description = description;
    if (startDate) project.startDate = new Date(startDate);
    if (endDate) project.endDate = new Date(endDate);
    if (status) project.status = status;
    if (assignedMembers) {
      project.assignedMembers = assignedMembers;
      // Notify newly assigned members
      const existingMembers = project.assignedMembers.map((m) => m.toString());
      const newMembers = assignedMembers.filter((m) => !existingMembers.includes(m.toString()));
      if (newMembers.length > 0) {
        const members = await User.find({ _id: { $in: newMembers } });
        const brand = await Brand.findById(project.brandId);
        for (const member of members) {
          await sendEmail({
            to: member.email,
            subject: `You've been assigned to project "${project.name}"`,
            html: `<p>Hello ${member.name},</p><p>You have been assigned to the project "${project.name}" in brand "${brand?.name || 'N/A'}".</p>`,
            text: `You have been assigned to the project "${project.name}".`,
          });
        }
      }
    }

    await project.save();
    await project.populate('createdBy', 'name email avatar');
    await project.populate('assignedMembers', 'name email avatar');
    await project.populate('brandId', 'name logo');

    return res.json({
      success: true,
      message: 'Project updated successfully',
      data: project,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to update project' });
  }
}

async function deleteProject(req, res) {
  try {
    const { id } = req.params;
    const project = await Project.findById(id);

    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && project.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    // Delete associated tasks
    await Task.deleteMany({ projectId: id });

    // Delete project
    await Project.findByIdAndDelete(id);

    return res.json({
      success: true,
      message: 'Project deleted successfully',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete project' });
  }
}

async function updateProjectProgress(req, res) {
  try {
    const { id } = req.params;
    const project = await Project.findById(id);

    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    const progress = await project.calculateProgress();

    return res.json({
      success: true,
      message: 'Project progress updated',
      data: { progress },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update progress' });
  }
}

async function getProjectStats(req, res) {
  try {
    const { id } = req.params;
    const project = await Project.findById(id);

    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Check access
    if (req.user.role !== 'admin') {
      const isCreator = project.createdBy.toString() === req.user.userId;
      const isAssigned = project.assignedMembers.includes(req.user.userId);
      const hasAccessible = (req.user.accessibleProjects || []).includes(project._id.toString());
      if (!isCreator && !isAssigned && !hasAccessible) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const [
      totalTasks,
      completedTasks,
      inProgressTasks,
      tasksByPriority,
      tasksByStatus,
      overdueTasks,
    ] = await Promise.all([
      Task.countDocuments({ projectId: id }),
      Task.countDocuments({ projectId: id, status: 'completed' }),
      Task.countDocuments({ projectId: id, status: 'in-progress' }),
      Task.aggregate([
        { $match: { projectId: project._id } },
        { $group: { _id: '$priority', count: { $sum: 1 } } },
      ]),
      Task.aggregate([
        { $match: { projectId: project._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Task.countDocuments({
        projectId: id,
        dueDate: { $lt: new Date() },
        status: { $nin: ['completed', 'cancelled'] },
      }),
    ]);

    return res.json({
      success: true,
      message: 'Project statistics retrieved',
      data: {
        totalTasks,
        completedTasks,
        inProgressTasks,
        progress: project.progress,
        tasksByPriority: tasksByPriority.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        tasksByStatus: tasksByStatus.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        overdueTasks,
        memberCount: project.assignedMembers.length,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve statistics' });
  }
}

module.exports = {
  getProjectsByBrand,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  updateProjectProgress,
  getProjectStats,
};
