const crypto = require('crypto');
const { validationResult } = require('express-validator');
const mongoose = require('mongoose');
const User = require('../models/User');
const { sendEmail } = require('../utils/sendEmail');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../utils/jwt');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

function buildAuthPayload(user) {
  return {
    userId: user._id.toString(),
    email: user.email,
    role: user.role,
    accessibleBrands: (user.accessibleBrands || []).map((b) => b.toString()),
    accessibleProjects: (user.accessibleProjects || []).map((p) => p.toString()),
  };
}

async function register(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', data: { errors: errors.array() } });
  }
  try {
    const { name, email, password, role } = req.body;
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }
    const user = await User.create({ name, email, password, role: role || 'user' });

    // Email verification token
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    user.emailVerificationToken = tokenHash;
    await user.save();

    // Send verification email (non-blocking - don't fail registration if email fails)
    const verifyUrl = `${process.env.FRONTEND_URL}/verify-email?token=${token}&email=${encodeURIComponent(user.email)}`;
    sendEmail({
      to: user.email,
      subject: 'Welcome to Project Tracker - Verify your email',
      html: `<p>Hello ${user.name},</p><p>Please verify your email by clicking <a href="${verifyUrl}">this link</a>.</p>`,
      text: `Verify your email: ${verifyUrl}`,
    }).catch((emailError) => {
      // Log email error but don't fail registration
      console.error('Failed to send verification email:', emailError.message);
    });

    return res.status(201).json({ 
      success: true, 
      message: 'Registration successful. Please verify your email.', 
      data: { id: user._id } 
    });
  } catch (e) {
    // Log error for debugging
    console.error('Registration error:', e.message);
    // Return more detailed error message in development
    const errorMessage = process.env.NODE_ENV === 'development' 
      ? `Registration failed: ${e.message}` 
      : 'Registration failed';
    return res.status(500).json({ success: false, message: errorMessage });
  }
}

async function login(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', data: { errors: errors.array() } });
  }
  try {
    const { email, password } = req.body;
    // Fetch full user document and explicitly include password (others are included by default)
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user) return res.status(401).json({ success: false, message: 'Invalid credentials' });
    if (!user.isActive) return res.status(401).json({ success: false, message: 'Account is inactive' });

    const match = await user.comparePassword(password);
    if (!match) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    const payload = buildAuthPayload(user);
    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    // Check for pending invitations
    const hasPendingInvitation = user.invitationToken && user.invitationExpires && user.invitationExpires > Date.now();

    const userSafe = {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      employeeId: user.employeeId || null,
      department: user.department || null,
      company: user.company || null,
      accessibleBrands: Array.isArray(user.accessibleBrands)
        ? user.accessibleBrands.map((b) => b.toString())
        : [],
      accessibleProjects: Array.isArray(user.accessibleProjects)
        ? user.accessibleProjects.map((p) => p.toString())
        : [],
      hasPendingInvitation, // Add flag for pending invitation
    };

    return res.json({ success: true, message: 'Login successful', data: { accessToken, refreshToken, user: userSafe } });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Login failed' });
  }
}

async function refreshToken(req, res) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ success: false, message: 'Token required' });
    const decoded = verifyRefreshToken(token);
    const user = await User.findById(decoded.userId).select('email role isActive accessibleProjects accessibleBrands');
    if (!user || !user.isActive) return res.status(401).json({ success: false, message: 'User inactive or not found' });
    const payload = buildAuthPayload(user);
    const accessToken = signAccessToken(payload);
    const refreshTokenNew = signRefreshToken(payload);
    return res.json({ success: true, message: 'Token refreshed', data: { accessToken, refreshToken: refreshTokenNew } });
  } catch (e) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

async function forgotPassword(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', data: { errors: errors.array() } });
  }
  try {
    const { email } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) return res.json({ success: true, message: 'If that email exists, a reset link was sent' });

    const token = user.generateResetToken();
    await user.save();
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${token}&email=${encodeURIComponent(user.email)}`;

    await sendEmail({
      to: user.email,
      subject: 'Reset your Project Tracker password',
      html: `<p>Reset your password by clicking <a href="${resetUrl}">this link</a>. This link expires in 10 minutes.</p>`,
      text: `Reset your password: ${resetUrl}`,
    });
    return res.json({ success: true, message: 'Password reset link sent' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to process request' });
  }
}

async function resetPassword(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', data: { errors: errors.array() } });
  }
  try {
    const { token, email, password } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({ email: email.toLowerCase(), resetPasswordToken: tokenHash, resetPasswordExpires: { $gt: Date.now() } }).select('+password');
    if (!user) return res.status(400).json({ success: false, message: 'Invalid or expired token' });
    user.password = password;
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();
    return res.json({ success: true, message: 'Password has been reset' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to reset password' });
  }
}

async function inviteUser(req, res) {
  try {
    const { email, targetType, targetId } = req.body;
    const invitedBy = req.user.userId;
    const inviter = await User.findById(invitedBy).select('company department role').lean();

    if (!inviter || (inviter.role !== 'admin' && inviter.role !== 'superadmin')) {
      return res.status(403).json({ success: false, message: 'Only admin or superadmin can send invitations' });
    }
    if (!['brand', 'project'].includes(String(targetType))) {
      return res.status(400).json({ success: false, message: 'targetType must be brand or project' });
    }
    if (!targetId) {
      return res.status(400).json({ success: false, message: 'targetId is required' });
    }

    let user = await User.findOne({ email: email.toLowerCase() });
    let isNewUser = false;
    
    if (!user) {
      // Create new external user
      user = await User.create({ 
        name: email.split('@')[0], 
        email, 
        password: crypto.randomBytes(12).toString('hex'), 
        role: 'external', 
        invitedBy 
      });
      isNewUser = true;
    }

    // Check if user is an internal user (has company/department matching inviter)
    const isInternalUser = user.company && user.department && 
                           inviter.company && inviter.department &&
                           user.company === inviter.company && 
                           user.department === inviter.department;

    // If internal user from same company/department, grant access immediately
    if (isInternalUser && (user.role === 'admin' || user.role === 'user')) {
      if (targetType === 'brand') {
        if (!user.accessibleBrands || !user.accessibleBrands.includes(targetId)) {
          user.accessibleBrands = user.accessibleBrands || [];
          user.accessibleBrands.push(targetId);
        }
        // Also grant access to all projects under this brand
        const Project = require('../models/Project');
        const projectsInBrand = await Project.find({ brandId: targetId }).select('_id');
        user.accessibleProjects = user.accessibleProjects || [];
        projectsInBrand.forEach(p => {
          if (!user.accessibleProjects.includes(p._id)) {
            user.accessibleProjects.push(p._id);
          }
        });
      } else if (targetType === 'project') {
        if (!user.accessibleProjects || !user.accessibleProjects.includes(targetId)) {
          user.accessibleProjects = user.accessibleProjects || [];
          user.accessibleProjects.push(targetId);
        }
      }
      await user.save();
      // Try to send email but don't fail if it doesn't work
      try {
        await sendEmail({
          to: user.email,
          subject: 'Access granted to Project Tracker',
          html: `<p>You have been granted access to the ${targetType}. You can now access it in your dashboard.</p>`,
          text: `You have been granted access to the ${targetType}.`,
        });
      } catch (emailError) {
        console.error('Failed to send access granted email:', emailError.message);
      }
      return res.json({ success: true, message: `Access granted to ${user.email}`, data: { granted: true, user: { _id: user._id, email: user.email, name: user.name } } });
    }

    // For external users or new users, send invitation
    // Save invitation context for in-app acceptance
    user.invitationType = targetType;
    user.invitationTargetId = targetId;
    const inviteToken = user.generateInvitationToken();
    await user.save();
    const inviteUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accept-invitation?token=${inviteToken}&email=${encodeURIComponent(user.email)}&type=${encodeURIComponent(targetType)}&id=${encodeURIComponent(targetId)}`;
    
    // Try to send email but don't fail if it doesn't work
    let emailSent = false;
    try {
      await sendEmail({
        to: user.email,
        subject: 'You are invited to Project Tracker',
        html: `<p>You have been invited to access the ${targetType}.</p><p>Accept your invitation <a href="${inviteUrl}">here</a>.</p><p>Or copy this link: ${inviteUrl}</p>`,
        text: `Accept your invitation: ${inviteUrl}`,
      });
      emailSent = true;
    } catch (emailError) {
      console.error('Failed to send invitation email:', emailError.message);
      // Still return success but mention email failed
    }
    
    return res.json({ 
      success: true, 
      message: emailSent ? 'Invitation sent' : 'Invitation created (email sending failed - user can accept via link)',
      data: { 
        invited: true, 
        emailSent,
        inviteUrl: emailSent ? undefined : inviteUrl, // Include URL if email failed
        user: { _id: user._id, email: user.email, name: user.name } 
      } 
    });
  } catch (e) {
    console.error('Invite user error:', e);
    return res.status(500).json({ success: false, message: 'Failed to send invitation', error: e.message });
  }
}

async function verifyInvitation(req, res) {
  try {
    const { token, email, name, password, type, id } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({ email: email.toLowerCase(), invitationToken: tokenHash, invitationExpires: { $gt: Date.now() } }).select('+password');
    if (!user) return res.status(400).json({ success: false, message: 'Invalid or expired token' });
    if (name) user.name = name;
    if (password) user.password = password;
    user.invitationToken = null;
    user.invitationExpires = null;
    if (!['admin', 'user', 'brand_admin'].includes(user.role)) {
      user.role = 'external';
    }
    if (type === 'project' && id) {
      const projId = id.toString();
      const exists = Array.isArray(user.accessibleProjects) && user.accessibleProjects.some((p) => p.toString() === projId);
      if (!exists) {
        user.accessibleProjects = user.accessibleProjects || [];
        user.accessibleProjects.push(projId);
      }
    } else if (type === 'brand' && id) {
      const brandId = id.toString();
      const existsB = Array.isArray(user.accessibleBrands) && user.accessibleBrands.some((b) => b.toString() === brandId);
      if (!existsB) {
        user.accessibleBrands = user.accessibleBrands || [];
        user.accessibleBrands.push(brandId);
      }
    }
    await user.save();
    return res.json({ success: true, message: 'Invitation accepted' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to accept invitation' });
  }
}

// Fetch pending invitation for current user
async function getMyInvitation(req, res) {
  try {
    const user = await User.findById(req.user.userId).select('email invitationToken invitationExpires invitationType invitationTargetId');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    const pending = !!(user.invitationToken && user.invitationExpires && user.invitationExpires > Date.now());
    return res.json({
      success: true,
      message: 'Invitation status',
      data: pending ? {
        email: user.email,
        type: user.invitationType || null,
        id: user.invitationTargetId || null,
        expiresAt: user.invitationExpires,
      } : null,
    });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to fetch invitation' });
  }
}

// Accept pending invitation for current authenticated user (no token needed)
async function acceptMyInvitation(req, res) {
  try {
    const user = await User.findById(req.user.userId).select('+password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    if (!user.invitationToken || !user.invitationExpires || user.invitationExpires <= Date.now()) {
      return res.status(400).json({ success: false, message: 'No pending invitation' });
    }
    const { type, id } = req.body || {};
    const effectiveType = user.invitationType || type;
    const effectiveId = (user.invitationTargetId && user.invitationTargetId.toString()) || id;
    
    // If context is missing, clear the invalid invitation and return helpful message
    if (!effectiveType || !effectiveId) {
      // Clear invalid invitation
      user.invitationToken = null;
      user.invitationExpires = null;
      user.invitationType = null;
      user.invitationTargetId = null;
      await user.save();
      return res.status(400).json({ 
        success: false, 
        message: 'Invitation context missing - invalid invitation cleared. Please ask for a new invitation.',
        cleared: true 
      });
    }
    
    // Grant access
    if (effectiveType === 'brand') {
      const brandId = effectiveId.toString();
      user.accessibleBrands = user.accessibleBrands || [];
      if (!user.accessibleBrands.find(x => x.toString() === brandId)) {
        user.accessibleBrands.push(brandId);
      }
      // Also grant access to all projects under this brand
      const Project = require('../models/Project');
      const projectsInBrand = await Project.find({ brandId }).select('_id');
      user.accessibleProjects = user.accessibleProjects || [];
      projectsInBrand.forEach(p => {
        const projIdStr = p._id.toString();
        if (!user.accessibleProjects.find(x => x.toString() === projIdStr)) {
          user.accessibleProjects.push(p._id);
        }
      });
    } else if (effectiveType === 'project') {
      const projectId = effectiveId.toString();
      user.accessibleProjects = user.accessibleProjects || [];
      if (!user.accessibleProjects.find(x => x.toString() === projectId)) {
        user.accessibleProjects.push(projectId);
      }
    }
    
    // Mark as accepted
    user.invitationToken = null;
    user.invitationExpires = null;
    user.invitationType = null;
    user.invitationTargetId = null;
    if (!['admin', 'user', 'superadmin'].includes(user.role)) {
      user.role = 'external';
    }
    await user.save();

    // Issue fresh tokens so new access rights (accessibleBrands/Projects) reflect immediately
    try {
      const { signAccessToken, signRefreshToken } = require('../utils/jwt');
      const payload = {
        userId: user._id.toString(),
        email: user.email,
        role: user.role,
        accessibleProjects: (user.accessibleProjects || []).map((p) => p.toString()),
        accessibleBrands: (user.accessibleBrands || []).map((b) => b.toString()),
      };
      const accessToken = signAccessToken(payload);
      const refreshToken = signRefreshToken(payload);
      return res.json({ success: true, message: 'Invitation accepted successfully', data: { accessToken, refreshToken } });
    } catch (_) {
      // If token issuing fails, still succeed without tokens
      return res.json({ success: true, message: 'Invitation accepted successfully' });
    }
  } catch (e) {
    console.error('Accept invitation error:', e);
    return res.status(500).json({ success: false, message: 'Failed to accept invitation', error: e.message });
  }
}

// Dismiss pending invitation
async function dismissMyInvitation(req, res) {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    user.invitationToken = null;
    user.invitationExpires = null;
    user.invitationType = null;
    user.invitationTargetId = null;
    await user.save();
    return res.json({ success: true, message: 'Invitation dismissed' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to dismiss invitation' });
  }
}
async function verifyEmail(req, res) {
  try {
    const { token, email } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({ email: email.toLowerCase(), emailVerificationToken: tokenHash });
    if (!user) return res.status(400).json({ success: false, message: 'Invalid token' });
    user.emailVerifiedAt = new Date();
    user.emailVerificationToken = null;
    await user.save();
    return res.json({ success: true, message: 'Email verified' });
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Failed to verify email' });
  }
}

async function importEmployees(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'File is required (XLSX/XLS/CSV)' });
    }

    const filePath = req.file.path;
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const raw = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
    // normalize keys: trim, lowercase, remove spaces/underscores
    const sheet = raw.map((row) => {
      const normalized = {};
      Object.keys(row).forEach((k) => {
        const nk = String(k).toLowerCase().replace(/\s+|_/g, '');
        normalized[nk] = row[k];
      });
      return normalized;
    });

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];
    const credentials = [];

    for (const row of sheet) {
      try {
        const employeeId = String(row.employeeid || '').trim();
        const name = String(row.name || '').trim();
        const email = String(row.email || '').trim().toLowerCase();
        const department = String(row.department || '').trim() || null;
        const company = String(row.company || '').trim() || null;
        const role = String(row.role || 'user').trim() || 'user';

        if (!name || !email) {
          skipped++;
          continue;
        }

        const firstName = name.split(/\s+/)[0] || 'User';
        const passwordPlain = `${firstName}@123`;

        let user = await User.findOne({ email }).select('+password');
        if (!user && employeeId) {
          user = await User.findOne({ employeeId }).select('+password');
        }

        if (!user) {
          user = await User.create({
            name,
            email,
            password: passwordPlain,
            role: ['admin', 'user', 'external', 'brand_admin'].includes(role) ? role : 'user',
            employeeId: employeeId || null,
            department,
            company,
          });
          created++;
          credentials.push({ name, email, password: passwordPlain });
        } else {
          // Update basic fields if changed
          user.name = name || user.name;
          user.role = ['admin', 'user', 'external', 'brand_admin'].includes(role) ? role : user.role;
          user.employeeId = employeeId || user.employeeId;
          user.department = department;
          user.company = company;
          // Reset password to policy if needed
          // do not overwrite password for existing users
          await user.save();
          updated++;
        }
      } catch (e) {
        errors.push(e.message);
      }
    }

    // cleanup
    try { fs.unlinkSync(filePath); } catch (_) {}

    return res.json({ success: true, message: 'Import completed', data: { created, updated, skipped, errorsCount: errors.length, credentials } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to import employees' });
  }
}

async function listEmployees(req, res) {
  try {
    const { role, company, department, q } = req.query;
    const filter = {};
    // Helper: case-insensitive exact, trim surrounding whitespace
    const ciEq = (value) => ({ $regex: `^\\s*${String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, $options: 'i' });
    
    // Fetch full user document to get company and department
    const fullUser = await User.findById(req.user.userId).select('role company department accessibleBrands accessibleProjects').lean();
    if (!fullUser) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    
    // Get user's role and company/department from the authenticated user
    const userRole = fullUser.role;
    const userCompany = fullUser.company;
    const userDepartment = fullUser.department;
    
    // If user is not superadmin, enforce filtering by their company and department
    let accessibleBrandIds = [];
    let accessibleProjectIds = [];
    
    if (userRole !== 'superadmin') {
      // Build main filter for users from same company/department
      const mainFilter = {};
      if (userCompany) {
        mainFilter.company = ciEq(userCompany);
      }
      if (userDepartment) {
        mainFilter.department = ciEq(userDepartment);
      }
      
      // Get brands and projects that belong to user's company/department
      // Also include brands/projects the user has been invited to
      const Brand = require('../models/Brand');
      const Project = require('../models/Project');
      
      const brandFilter = {};
      if (userCompany) brandFilter.company = ciEq(userCompany);
      if (userDepartment) brandFilter.department = ciEq(userDepartment);
      
      const projectFilter = {};
      if (userCompany) projectFilter.company = ciEq(userCompany);
      if (userDepartment) projectFilter.department = ciEq(userDepartment);
      
      // Get all brands that belong to user's company/department
      const brands = await Brand.find(brandFilter).select('_id').lean();
      accessibleBrandIds = brands.map(b => b._id.toString());
      
      // Also include brands from user's accessibleBrands
      if (fullUser.accessibleBrands && fullUser.accessibleBrands.length > 0) {
        const userAccessibleBrands = fullUser.accessibleBrands.map(b => b.toString());
        accessibleBrandIds = [...new Set([...accessibleBrandIds, ...userAccessibleBrands])];
      }
      
      // Get all projects that belong to user's company/department or under accessible brands
      if (accessibleBrandIds.length > 0) {
        const projects = await Project.find({
          $or: [
            projectFilter,
            { brandId: { $in: accessibleBrandIds.map(id => new mongoose.Types.ObjectId(id)) } }
          ]
        }).select('_id').lean();
        accessibleProjectIds = projects.map(p => p._id.toString());
      } else {
        const projects = await Project.find(projectFilter).select('_id').lean();
        accessibleProjectIds = projects.map(p => p._id.toString());
      }
      
      // Also include projects from user's accessibleProjects
      if (fullUser.accessibleProjects && fullUser.accessibleProjects.length > 0) {
        const userAccessibleProjects = fullUser.accessibleProjects.map(p => p.toString());
        accessibleProjectIds = [...new Set([...accessibleProjectIds, ...userAccessibleProjects])];
      }
      
      // If context provided, include externals with explicit access
      const { projectId, brandId } = req.query;
      if (projectId || brandId) {
        // If projectId provided, get project's company/department and use that instead
        let contextCompany = userCompany;
        let contextDepartment = userDepartment;
        
        if (projectId) {
          const Project = require('../models/Project');
          const project = await Project.findById(projectId).select('company department brandId').lean();
          if (project) {
            contextCompany = project.company || contextCompany;
            contextDepartment = project.department || contextDepartment;
          }
        } else if (brandId) {
          const Brand = require('../models/Brand');
          const brand = await Brand.findById(brandId).select('company department').lean();
          if (brand) {
            contextCompany = brand.company || contextCompany;
            contextDepartment = brand.department || contextDepartment;
          }
        }
        
        // Build filter for project's/brand's company/department - show ALL roles
        const contextMainFilter = {};
        if (contextCompany) {
          contextMainFilter.company = ciEq(contextCompany);
        }
        if (contextDepartment) {
          contextMainFilter.department = ciEq(contextDepartment);
        }
        
        // Build filter for user's own company/department
        const userMainFilter = {};
        if (userCompany) {
          userMainFilter.company = ciEq(userCompany);
        }
        if (userDepartment) {
          userMainFilter.department = ciEq(userDepartment);
        }
        
        // Get project's brand to include brand members
        let projectBrandId = null;
        let brandMembersFilter = null;
        if (projectId) {
          const Project = require('../models/Project');
          const project = await Project.findById(projectId).select('brandId').lean();
          if (project && project.brandId) {
            projectBrandId = project.brandId;
            const Brand = require('../models/Brand');
            const brand = await Brand.findById(projectBrandId).select('members').lean();
            if (brand && brand.members && brand.members.length > 0) {
              // Include brand members
              brandMembersFilter = { _id: { $in: brand.members } };
            }
          }
        }
        
        const contextOr = [];
        
        // Add project's/brand's company/department employees
        if (Object.keys(contextMainFilter).length > 0) {
          contextOr.push(contextMainFilter);
        }
        
        // Add user's own company/department employees (always include, even if same as project)
        if (Object.keys(userMainFilter).length > 0) {
          contextOr.push(userMainFilter);
        }
        
        // Add brand members if project has a brand
        if (brandMembersFilter) {
          contextOr.push(brandMembersFilter);
        }
        
        // Add external users who have been invited
        if (projectId) {
          contextOr.push({ accessibleProjects: projectId });
        }
        if (brandId) {
          contextOr.push({ accessibleBrands: brandId });
        }
        
        // Also add users from user's accessible brands/projects
        if (accessibleBrandIds.length > 0 || accessibleProjectIds.length > 0) {
          const accessibleConditions = [];
          if (accessibleBrandIds.length > 0) {
            accessibleConditions.push({ accessibleBrands: { $in: accessibleBrandIds.map(id => new mongoose.Types.ObjectId(id)) } });
          }
          if (accessibleProjectIds.length > 0) {
            accessibleConditions.push({ accessibleProjects: { $in: accessibleProjectIds.map(id => new mongoose.Types.ObjectId(id)) } });
          }
          if (accessibleConditions.length > 0) {
            if (accessibleConditions.length === 1) {
              contextOr.push(accessibleConditions[0]);
            } else {
              contextOr.push({ $or: accessibleConditions });
            }
          }
        }
        
        // Combine filters - show all roles from project's company/department OR user's company/department OR invited users
        if (contextOr.length > 0) {
          filter.$or = contextOr;
        }
        // Remove any role filter to show all roles
        delete filter.role;
      } else {
        // Build combined filter: users from same company/department OR external users with access
        const combinedOr = [];
        
        // Add main filter (same company/department)
        if (Object.keys(mainFilter).length > 0) {
          combinedOr.push(mainFilter);
        }
        
        // Add external users who have been invited to accessible brands/projects
        const externalConditions = [];
        if (accessibleBrandIds.length > 0) {
          externalConditions.push({ accessibleBrands: { $in: accessibleBrandIds.map(id => new mongoose.Types.ObjectId(id)) } });
        }
        if (accessibleProjectIds.length > 0) {
          externalConditions.push({ accessibleProjects: { $in: accessibleProjectIds.map(id => new mongoose.Types.ObjectId(id)) } });
        }
        
        if (externalConditions.length > 0) {
          // If multiple external conditions, wrap in $or; otherwise add directly
          if (externalConditions.length === 1) {
            combinedOr.push(externalConditions[0]);
          } else {
            combinedOr.push({ $or: externalConditions });
          }
        }
        
        if (combinedOr.length > 0) {
          filter.$or = combinedOr;
        } else if (Object.keys(mainFilter).length > 0) {
          // If no external conditions, just use main filter
          Object.assign(filter, mainFilter);
        }
      }
    } else {
      // Superadmin can filter by any company/department if provided
      // If projectId is provided, use that project's company/department
      const { projectId, brandId } = req.query;
      let targetCompany = company;
      let targetDepartment = department;
      
      // If projectId provided, get project's company/department
      if (projectId) {
        const Project = require('../models/Project');
        const project = await Project.findById(projectId).select('company department').lean();
        if (project) {
          targetCompany = targetCompany || project.company;
          targetDepartment = targetDepartment || project.department;
        }
      }
      // If brandId provided but no projectId, get brand's company/department
      else if (brandId) {
        const Brand = require('../models/Brand');
        const brand = await Brand.findById(brandId).select('company department').lean();
        if (brand) {
          targetCompany = targetCompany || brand.company;
          targetDepartment = targetDepartment || brand.department;
        }
      }
      
      // Apply filters
      // For project/brand context, always show all roles (admin, user, external) from company/department
      // Only apply role filter if explicitly provided AND not in project/brand context
      if (role && !projectId && !brandId) {
        filter.role = role;
      }
      // Note: When projectId/brandId is provided, we show ALL roles from that project's company/department
      
      if (targetCompany) filter.company = ciEq(targetCompany);
      if (targetDepartment) filter.department = ciEq(targetDepartment);
      
      // Also include external users who have been invited to this project/brand
      if (projectId || brandId) {
        const contextOr = [];
        if (projectId) {
          contextOr.push({ accessibleProjects: projectId });
        }
        if (brandId) {
          contextOr.push({ accessibleBrands: brandId });
        }
        
        if (contextOr.length > 0) {
          // Combine company/department filter with external users
          // Show ALL roles from company/department (admin, user, etc.)
          const combinedOr = [];
          if (targetCompany || targetDepartment) {
            const mainFilter = {};
            if (targetCompany) mainFilter.company = ciEq(targetCompany);
            if (targetDepartment) mainFilter.department = ciEq(targetDepartment);
            // No role filter - show all roles (admin, user, external) from same company/department
            combinedOr.push(mainFilter);
          }
          // Add external users who have been invited
          combinedOr.push(...contextOr);
          
          if (combinedOr.length > 1) {
            filter.$or = combinedOr;
          } else if (combinedOr.length === 1) {
            filter.$or = combinedOr;
          }
          // Explicitly remove role filter to show all roles
          delete filter.role;
        } else if (targetCompany || targetDepartment) {
          // Only company/department filter, no external context
          // Still show all roles from same company/department
          delete filter.role;
        }
      }
    }
    
    if (q) {
      // Combine search with existing filter using $and
      const searchOr = [
        { name: new RegExp(q, 'i') },
        { email: new RegExp(q, 'i') },
        { employeeId: new RegExp(q, 'i') },
      ];
      
      // If filter has $or, wrap it and combine with search
      if (filter.$or) {
        const existingOr = filter.$or;
        delete filter.$or;
        filter.$and = [
          { $or: existingOr },
          { $or: searchOr }
        ];
      } else if (Object.keys(filter).length > 0) {
        // If filter has other properties, combine with search using $and
        const existingFilter = { ...filter };
        Object.keys(filter).forEach(key => delete filter[key]);
        filter.$and = [
          existingFilter,
          { $or: searchOr }
        ];
      } else {
        // If filter is empty, just use search
        filter.$or = searchOr;
      }
    }

    // Debug log
    try { 
      console.log('👥 Employees filter:', { 
        userRole, 
        role, 
        company: filter.company || company, 
        department: filter.department || department, 
        q,
        accessibleBrands: accessibleBrandIds.length,
        accessibleProjects: accessibleProjectIds.length,
        filterKeys: Object.keys(filter),
        filterHasOr: !!filter.$or,
        filterHasAnd: !!filter.$and,
        filter: JSON.stringify(filter).substring(0, 500)
      }); 
    } catch (_) {}

    // Select fields including invitedBy and accessibleBrands/Projects for checking
    let users;
    try {
      users = await User.find(filter).select('name email role employeeId department company invitedBy invitationToken invitationExpires accessibleBrands accessibleProjects').lean();
      console.log(`👥 Employees found: ${users?.length || 0}`);
      if (userRole === 'superadmin' && (!users || users.length === 0)) {
        console.log('⚠️ Superadmin got 0 employees - checking filter:', filter);
      }
    } catch (err) {
      console.error('❌ Error querying users:', err);
      throw err;
    }
    
    // Format users to include invitation status
    users = users.map(u => {
      // Check if user has pending invitation
      const hasPendingInvitation = u.invitationToken && u.invitationExpires && new Date(u.invitationExpires) > new Date();
      
      // Check if user is external (has accessibleBrands or accessibleProjects but doesn't match company/department)
      const hasExternalAccess = (u.accessibleBrands && u.accessibleBrands.length > 0) || 
                                (u.accessibleProjects && u.accessibleProjects.length > 0);
      
      // Helper to test if a value matches the regex pattern (case-insensitive)
      const matchesPattern = (pattern, value) => {
        if (!pattern || !value) return false;
        try {
          const regex = new RegExp(pattern.replace(/^\^|\\s|\$/g, ''), 'i');
          return regex.test(value.trim());
        } catch {
          return false;
        }
      };
      
      const companyPattern = userCompany ? `^\\s*${String(userCompany).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$` : null;
      const departmentPattern = userDepartment ? `^\\s*${String(userDepartment).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$` : null;
      
      const matchesCompany = !userCompany || (u.company && matchesPattern(companyPattern, u.company));
      const matchesDepartment = !userDepartment || (u.department && matchesPattern(departmentPattern, u.department));
      const isExternal = hasExternalAccess && (!matchesCompany || !matchesDepartment);
      
      return {
        _id: u._id,
        name: u.name,
        email: u.email,
        role: isExternal ? 'external' : u.role, // Override role to show as external if they have external access
        employeeId: u.employeeId,
        department: u.department,
        company: u.company,
        invitedBy: u.invitedBy,
        hasPendingInvitation,
      };
    });
    // If no users found with department filter, fallback to company-only for better UX (only for superadmin)
    if (userRole === 'superadmin' && department && (!users || users.length === 0) && company) {
      const fallbackFilter = { ...(role ? { role } : {}), company: ciEq(company) };
      if (q) {
        fallbackFilter.$or = [
          { name: new RegExp(q, 'i') },
          { email: new RegExp(q, 'i') },
          { employeeId: new RegExp(q, 'i') },
        ];
      }
      let fallbackUsers = await User.find(fallbackFilter).select('name email role employeeId department company invitedBy invitationToken invitationExpires').lean();
      users = fallbackUsers.map(u => {
        const hasPendingInvitation = u.invitationToken && u.invitationExpires && new Date(u.invitationExpires) > new Date();
        return {
          _id: u._id,
          name: u.name,
          email: u.email,
          role: u.role,
          employeeId: u.employeeId,
          department: u.department,
          company: u.company,
          invitedBy: u.invitedBy,
          hasPendingInvitation,
        };
      });
      try { console.log(`👥 Fallback employees (company-only) found: ${users?.length || 0}`); } catch (_) {}
    }
    return res.json({ success: true, message: 'Employees fetched', data: users });
  } catch (error) {
    console.error('listEmployees error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch employees' });
  }
}

module.exports = {
  register,
  login,
  refreshToken,
  forgotPassword,
  resetPassword,
  inviteUser,
  verifyInvitation,
  getMyInvitation,
  acceptMyInvitation,
  dismissMyInvitation,
  verifyEmail,
  importEmployees,
  listEmployees,
};


