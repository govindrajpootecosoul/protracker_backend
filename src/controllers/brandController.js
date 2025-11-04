const Brand = require('../models/Brand');
const Project = require('../models/Project');
const User = require('../models/User');
const { sendEmail } = require('../utils/sendEmail');

// Helper function for pagination
function getPaginationParams(req) {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

// Helper function for role-based filtering
function buildBrandQuery(user) {
  if (user.role === 'admin' || user.role === 'superadmin') {
    return {};
  }
  // Users and external users see brands they created, are members of,
  // have explicit access to, OR match their company and department
  const conditions = [
    { createdBy: user.userId },
    { members: user.userId },
  ];

  if (Array.isArray(user.accessibleBrands) && user.accessibleBrands.length > 0) {
    conditions.push({ _id: { $in: user.accessibleBrands } });
  }

  if (user.company && user.department) {
    conditions.push({ company: user.company, department: user.department });
  }

  return { $or: conditions };
}

async function getAllBrands(req, res) {
  try {
    const { page, limit, skip } = getPaginationParams(req);
    
    // Fetch full user data including company and department
    const fullUser = await User.findById(req.user.userId).select('company department role').lean();
    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    
    // Merge full user data with req.user for query building
    const userWithCompanyDept = { ...req.user, company: fullUser.company, department: fullUser.department };
    const query = buildBrandQuery(userWithCompanyDept);

    const [brands, total] = await Promise.all([
      Brand.find(query)
        .populate('createdBy', 'name email')
        .populate('members', 'name email avatar')
        .populate('projectCount')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean({ virtuals: true }),
      Brand.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Brands retrieved successfully',
      data: brands,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve brands' });
  }
}

async function getBrandById(req, res) {
  try {
    const { id } = req.params;
    const brand = await Brand.findById(id)
      .populate('createdBy', 'name email avatar')
      .populate('members', 'name email avatar role')
      .lean();

    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check access
    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      const isCreator = brand.createdBy?._id.toString() === req.user.userId;
      const isMember = brand.members?.some((m) => m._id.toString() === req.user.userId);
      let hasExplicit = false;
      try {
        const fullUser = await User.findById(req.user.userId).select('accessibleBrands').lean();
        hasExplicit = Array.isArray(fullUser?.accessibleBrands) && fullUser.accessibleBrands.some((id) => id.toString() === id);
      } catch (_) {}
      if (!isCreator && !isMember && !hasExplicit) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    // Get projects for this brand
    const projects = await Project.find({ brandId: id })
      .populate('createdBy', 'name email')
      .populate('assignedMembers', 'name email')
      .select('-comments -links')
      .lean();

    return res.json({
      success: true,
      message: 'Brand retrieved successfully',
      data: { ...brand, projects },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve brand' });
  }
}

async function createBrand(req, res) {
  try {
    const { name, logo, description, company, department } = req.body;

    // Fetch full user data including company and department
    const fullUser = await User.findById(req.user.userId).select('company department role').lean();
    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    // Superadmin must provide company and department
    if (req.user.role === 'superadmin') {
      if (!company || !department) {
        return res.status(400).json({ success: false, message: 'Company and department are required for brand creation' });
      }
    }

    // If admin, auto-set their company/department (users cannot create brands - route already blocks them)
    let finalCompany = company || null;
    let finalDepartment = department || null;
    if (req.user.role === 'admin') {
      if (!fullUser.company || !fullUser.department) {
        return res.status(400).json({ success: false, message: 'Admin must have company and department assigned to create brands' });
      }
      finalCompany = fullUser.company;
      finalDepartment = fullUser.department;
      // Ignore any company/department values sent in request for admin
    }

    const brand = await Brand.create({
      name,
      logo,
      description,
      company: finalCompany,
      department: finalDepartment,
      createdBy: req.user.userId,
    });

    await brand.populate('createdBy', 'name email');
    await brand.populate('members', 'name email');

    return res.status(201).json({
      success: true,
      message: 'Brand created successfully',
      data: brand,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to create brand' });
  }
}

async function updateBrand(req, res) {
  try {
    const { id } = req.params;
    const brand = await Brand.findById(id);

    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && brand.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    const { name, logo, description, status } = req.body;
    if (name) brand.name = name;
    if (logo !== undefined) brand.logo = logo;
    if (description !== undefined) brand.description = description;
    if (status && req.user.role === 'admin') brand.status = status;

    await brand.save();
    await brand.populate('createdBy', 'name email');
    await brand.populate('members', 'name email');

    return res.json({
      success: true,
      message: 'Brand updated successfully',
      data: brand,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to update brand' });
  }
}

async function deleteBrand(req, res) {
  try {
    const { id } = req.params;
    const brand = await Brand.findById(id);

    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check permissions - Admin/Superadmin can delete any brand, users can only delete their own
    const canDelete = 
      req.user.role === 'superadmin' || 
      req.user.role === 'admin' || 
      brand.createdBy.toString() === req.user.userId;

    if (!canDelete) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    // Check if brand has associated projects
    const projectCount = await Project.countDocuments({ brandId: id });
    
    if (projectCount > 0) {
      // Option 1: Delete associated projects and tasks (cascade delete)
      // Delete all tasks under projects of this brand
      const projects = await Project.find({ brandId: id }).select('_id').lean();
      const projectIds = projects.map(p => p._id);
      
      const Task = require('../models/Task');
      await Task.deleteMany({ projectId: { $in: projectIds } });
      
      // Delete all projects under this brand
      await Project.deleteMany({ brandId: id });
    }

    // Delete the brand
    await Brand.findByIdAndDelete(id);

    return res.json({
      success: true,
      message: `Brand deleted successfully${projectCount > 0 ? ` along with ${projectCount} project(s) and their tasks` : ''}`,
    });
  } catch (error) {
    console.error('Delete brand error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete brand', error: error.message });
  }
}

async function getBrandMembers(req, res) {
  try {
    const { id } = req.params;
    const brand = await Brand.findById(id).populate('members', 'name email avatar role').lean();

    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check access
    if (req.user.role !== 'admin') {
      const isCreator = brand.createdBy?.toString() === req.user.userId;
      const isMember = brand.members?.some((m) => m._id.toString() === req.user.userId);
      if (!isCreator && !isMember) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    return res.json({
      success: true,
      message: 'Members retrieved successfully',
      data: brand.members || [],
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve members' });
  }
}

async function addBrandMember(req, res) {
  try {
    const { id } = req.params;
    const { userId } = req.body;

    const brand = await Brand.findById(id);
    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && brand.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (brand.members.includes(userId)) {
      return res.status(400).json({ success: false, message: 'User is already a member' });
    }

    await brand.addMember(userId);

    // Send notification email
    await sendEmail({
      to: user.email,
      subject: `You've been added to ${brand.name}`,
      html: `<p>Hello ${user.name},</p><p>You have been added as a member to the brand "${brand.name}".</p>`,
      text: `You have been added as a member to the brand "${brand.name}".`,
    });

    await brand.populate('members', 'name email avatar');
    return res.json({
      success: true,
      message: 'Member added successfully',
      data: brand,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to add member' });
  }
}

async function removeBrandMember(req, res) {
  try {
    const { id, userId } = req.params;

    const brand = await Brand.findById(id);
    if (!brand) {
      return res.status(404).json({ success: false, message: 'Brand not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && brand.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    if (!brand.members.includes(userId)) {
      return res.status(400).json({ success: false, message: 'User is not a member' });
    }

    // Don't allow removing the creator
    if (brand.createdBy.toString() === userId) {
      return res.status(400).json({ success: false, message: 'Cannot remove brand creator' });
    }

    await brand.removeMember(userId);

    await brand.populate('members', 'name email avatar');
    return res.json({
      success: true,
      message: 'Member removed successfully',
      data: brand,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to remove member' });
  }
}

module.exports = {
  getAllBrands,
  getBrandById,
  createBrand,
  updateBrand,
  deleteBrand,
  getBrandMembers,
  addBrandMember,
  removeBrandMember,
};
