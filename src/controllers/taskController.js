const Task = require('../models/Task');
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

async function getTasksByProject(req, res) {
  try {
    const { projectId } = req.params;
    const { page, limit, skip } = getPaginationParams(req);
    const { status, priority, assignedTo } = req.query;

    // Verify project access
    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      const isCreator = project.createdBy?.toString() === req.user.userId;
      const isAssigned = project.assignedMembers?.some((m) => m.toString() === req.user.userId);
      const hasAccessible = (req.user.accessibleProjects || []).includes(projectId);
      
      // Check if user's company/department matches project's company/department
      let matchesCompanyDept = false;
      if (req.user.role === 'user') {
        const fullUser = await User.findById(req.user.userId).select('company department').lean();
        const userCompany = fullUser?.company;
        const userDepartment = fullUser?.department;
        const projectCompany = project.company;
        const projectDepartment = project.department;
        
        if (userCompany && projectCompany && userDepartment && projectDepartment) {
          // Helper: case-insensitive exact match
          const matches = (a, b) => {
            if (!a || !b) return false;
            return a.trim().toLowerCase() === b.trim().toLowerCase();
          };
          matchesCompanyDept = matches(userCompany, projectCompany) && matches(userDepartment, projectDepartment);
        }
      }
      
      if (!isCreator && !isAssigned && !hasAccessible && !matchesCompanyDept) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const query = { projectId };
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (assignedTo) query.assignedTo = assignedTo;
    
    // For all users, show all tasks in the project they have access to
    // Project access is already verified above - if user can see the project, they can see all its tasks
    // This is consistent with how projects work - if project is accessible, all tasks should be visible

    console.log('📋 getTasksByProject:', {
      projectId,
      userRole: req.user.role,
      userId: req.user.userId,
      query: JSON.stringify(query)
    });

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate('createdBy', 'name email avatar')
        .populate('assignedTo', 'name email avatar')
        .populate('projectId', 'name brandId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(query),
    ]);
    
    console.log('📋 Tasks found:', total, 'for project:', projectId);

    return res.json({
      success: true,
      message: 'Tasks retrieved successfully',
      data: tasks,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve tasks' });
  }
}

async function getTaskById(req, res) {
  try {
    const { id } = req.params;
    const task = await Task.findById(id)
      .populate('createdBy', 'name email avatar')
      .populate('assignedTo', 'name email avatar')
      .populate('projectId', 'name brandId')
      .populate('comments.author', 'name email avatar')
      .lean();

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check access
    if (req.user.role !== 'admin') {
      const isCreator = task.createdBy?._id.toString() === req.user.userId;
      const isAssignee = task.assignedTo?._id.toString() === req.user.userId;
      const hasAccessible = (req.user.accessibleProjects || []).includes(task.projectId?._id.toString());
      if (!isCreator && !isAssignee && !hasAccessible) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    return res.json({
      success: true,
      message: 'Task retrieved successfully',
      data: task,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve task' });
  }
}

async function createTask(req, res) {
  try {
    const {
      title,
      description,
      projectId,
      assignedTo,
      priority,
      status,
      isRecurring,
      recurringType,
      dueDate,
      estimatedHours,
      links,
      attachments,
    } = req.body;

    // Verify project access
    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Superadmin and admin can always create tasks
    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      const isCreator = project.createdBy.toString() === req.user.userId;
      const isAssigned = project.assignedMembers?.some((m) => m.toString() === req.user.userId);
      const hasAccessible = (req.user.accessibleProjects || []).some(p => p.toString() === projectId.toString());
      
      if (!isCreator && !isAssigned && !hasAccessible) {
        return res.status(403).json({ success: false, message: 'Permission denied to create task in this project' });
      }
    }

    // role-based constraints
    let finalAssignedTo = assignedTo || null;
    if (req.user.role === 'user') {
      finalAssignedTo = req.user.userId; // self-assignment only
    }

    if (finalAssignedTo && req.user.role === 'admin') {
      // ensure admin assigns within same company & department OR to users with accessible projects
      const assignee = await User.findById(finalAssignedTo).select('company department accessibleProjects').lean();
      if (!assignee) {
        return res.status(404).json({ success: false, message: 'Assignee not found' });
      }
      
      // Check if assignee is in same company & department
      const matchesCompany = !req.user.company || (assignee.company && assignee.company === req.user.company);
      const matchesDepartment = !req.user.department || (assignee.department && assignee.department === req.user.department);
      const isSameCompanyDept = matchesCompany && matchesDepartment;
      
      // Check if assignee has access to this project (invited user)
      const hasProjectAccess = assignee.accessibleProjects && 
                               assignee.accessibleProjects.some(p => p.toString() === projectId.toString());
      
      // Allow if same company/department OR has project access
      if (!isSameCompanyDept && !hasProjectAccess) {
        return res.status(403).json({ success: false, message: 'Admins can assign only within their company and department, or to users with access to this project' });
      }
    }
    // Superadmin can assign to anyone, no restrictions

    const creator = await User.findById(req.user.userId).lean();

    const task = await Task.create({
      title,
      description,
      projectId,
      createdBy: req.user.userId,
      assignedTo: finalAssignedTo,
      assignedBy: req.user.userId,
      assignedByName: creator?.name || null,
      priority: priority || 'medium',
      status: status || 'yts',
      isRecurring,
      recurringType,
      dueDate: dueDate ? new Date(dueDate) : null,
      estimatedHours,
      links: links || [],
      attachments: attachments || [],
      company: creator?.company || null,
      department: creator?.department || null,
    });

    // Notify assigned user
    if (finalAssignedTo) {
      const assignee = await User.findById(finalAssignedTo);
      if (assignee) {
        task.assignedToName = assignee.name;
        await task.save();
        await sendEmail({
          to: assignee.email,
          subject: `New task assigned: "${title}"`,
          html: `<p>Hello ${assignee.name},</p><p>You have been assigned a new task "${title}" in project "${project.name}".</p>`,
          text: `You have been assigned a new task "${title}" in project "${project.name}".`,
        });
      }
    }

    await task.populate('createdBy', 'name email avatar');
    await task.populate('assignedTo', 'name email avatar');
    await task.populate('projectId', 'name');

    return res.status(201).json({
      success: true,
      message: 'Task created successfully',
      data: task,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to create task' });
  }
}

async function updateTask(req, res) {
  try {
    const { id } = req.params;
    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check permissions - Superadmin and admin can always update
    // Regular users can only update if they are assigned to the task
    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      // Only assigned user can edit (not creator unless assigned)
      if (task.assignedTo?.toString() !== req.user.userId) {
        return res.status(403).json({ success: false, message: 'Only the assigned user can edit this task' });
      }
    }

    const {
      title,
      description,
      priority,
      status,
      assignedTo,
      isRecurring,
      recurringType,
      dueDate,
      estimatedHours,
      actualHours,
      links,
      attachments,
    } = req.body;

    if (title) task.title = title;
    if (description !== undefined) task.description = description;
    if (priority) task.priority = priority;
    if (status !== undefined) task.status = status;
    if (isRecurring !== undefined) task.isRecurring = isRecurring;
    if (recurringType !== undefined) task.recurringType = recurringType;
    if (dueDate !== undefined) task.dueDate = dueDate ? new Date(dueDate) : null;
    if (estimatedHours !== undefined) task.estimatedHours = estimatedHours;
    if (actualHours !== undefined) task.actualHours = actualHours;
    if (links) task.links = links;
    if (attachments) task.attachments = attachments;
    
    // Handle assignedTo update
    if (assignedTo !== undefined) {
      if (assignedTo) {
        // Superadmin can assign to anyone, no restrictions
        if (req.user.role === 'superadmin') {
          const assignee = await User.findById(assignedTo);
          if (!assignee) {
            return res.status(404).json({ success: false, message: 'Assignee not found' });
          }
          task.assignedTo = assignedTo;
          task.assignedToName = assignee.name;
        }
        // Admin can assign within company/department or to users with project access
        else if (req.user.role === 'admin') {
          const assignee = await User.findById(assignedTo).select('company department accessibleProjects').lean();
          if (!assignee) {
            return res.status(404).json({ success: false, message: 'Assignee not found' });
          }
          
          const adminUser = await User.findById(req.user.userId).lean();
          const matchesCompany = !adminUser?.company || (assignee.company && assignee.company === adminUser.company);
          const matchesDepartment = !adminUser?.department || (assignee.department && assignee.department === adminUser.department);
          const isSameCompanyDept = matchesCompany && matchesDepartment;
          
          const project = await Project.findById(task.projectId).lean();
          const hasProjectAccess = assignee.accessibleProjects && 
                                   assignee.accessibleProjects.some(p => p.toString() === task.projectId.toString());
          
          if (!isSameCompanyDept && !hasProjectAccess) {
            return res.status(403).json({ success: false, message: 'Admins can assign only within their company and department, or to users with access to this project' });
          }
          
          task.assignedTo = assignedTo;
          task.assignedToName = assignee.name;
        }
        // Regular users can only assign to themselves
        else {
          if (assignedTo !== req.user.userId) {
            return res.status(403).json({ success: false, message: 'You can only assign tasks to yourself' });
          }
          const assignee = await User.findById(assignedTo);
          if (assignee) {
            task.assignedTo = assignedTo;
            task.assignedToName = assignee.name;
          }
        }
      } else {
        // Unassign task
        task.assignedTo = null;
        task.assignedToName = null;
      }
    }

    await task.save();

    await task.populate('createdBy', 'name email avatar');
    await task.populate('assignedTo', 'name email avatar');
    await task.populate('projectId', 'name');

    // Notify assigned user if assignment changed
    if (assignedTo !== undefined && task.assignedTo) {
      const assignee = await User.findById(task.assignedTo);
      if (assignee) {
        const project = await Project.findById(task.projectId);
        await sendEmail({
          to: assignee.email,
          subject: `Task assigned: "${task.title}"`,
          html: `<p>Hello ${assignee.name},</p><p>You have been assigned the task "${task.title}" in project "${project?.name || 'N/A'}".</p>`,
          text: `You have been assigned the task "${task.title}".`,
        });
      }
    }

    return res.json({
      success: true,
      message: 'Task updated successfully',
      data: task,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: 'Failed to update task' });
  }
}

async function deleteTask(req, res) {
  try {
    const { id } = req.params;
    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && task.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    await Task.findByIdAndDelete(id);

    return res.json({
      success: true,
      message: 'Task deleted successfully',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete task' });
  }
}

async function updateTaskStatus(req, res) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Superadmin and admin can always update status
    // Regular users can only update status if they are assigned to the task
    if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      const isAssignee = task.assignedTo?.toString() === req.user.userId;
      
      // Only assigned user can update status
      if (!isAssignee) {
        return res.status(403).json({ success: false, message: 'Only the assigned user can update task status' });
      }
    }

    task.status = status;
    await task.save();

    await task.populate('createdBy', 'name email avatar');
    await task.populate('assignedTo', 'name email avatar');
    await task.populate('projectId', 'name');

    return res.json({
      success: true,
      message: 'Task status updated successfully',
      data: task,
    });
  } catch (error) {
    console.error('Update task status error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update task status', error: error.message });
  }
}

async function assignTask(req, res) {
  try {
    const { id } = req.params;
    const { assignedTo } = req.body;

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check permissions
    if (req.user.role !== 'admin' && req.user.role !== 'superadmin' && task.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Permission denied' });
    }

    if (assignedTo) {
      const assignee = await User.findById(assignedTo);
      if (!assignee) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      // Superadmin can assign to anyone, no restrictions
      // If admin, enforce same company/department or project access
      if (req.user.role === 'admin') {
        const adminUser = await User.findById(req.user.userId).lean();
        const matchesCompany = !adminUser?.company || (assignee.company && assignee.company === adminUser.company);
        const matchesDepartment = !adminUser?.department || (assignee.department && assignee.department === adminUser.department);
        const isSameCompanyDept = matchesCompany && matchesDepartment;
        
        const project = await Project.findById(task.projectId).lean();
        const hasProjectAccess = assignee.accessibleProjects && 
                                 assignee.accessibleProjects.some(p => p.toString() === task.projectId.toString());
        
        if (!isSameCompanyDept && !hasProjectAccess) {
          return res.status(403).json({ success: false, message: 'Admins can assign only within their company and department, or to users with access to this project' });
        }
      }
      // Superadmin can assign to anyone - no restrictions needed

      task.assignedTo = assignedTo;
      task.assignedToName = assignee.name;
      await task.save();

      // Notify assigned user
      const project = await Project.findById(task.projectId);
      await sendEmail({
        to: assignee.email,
        subject: `Task assigned: "${task.title}"`,
        html: `<p>Hello ${assignee.name},</p><p>You have been assigned the task "${task.title}" in project "${project?.name || 'N/A'}".</p>`,
        text: `You have been assigned the task "${task.title}".`,
      });
    } else {
      task.assignedTo = null;
      await task.save();
    }

    await task.populate('createdBy', 'name email avatar');
    await task.populate('assignedTo', 'name email avatar');
    await task.populate('projectId', 'name');

    return res.json({
      success: true,
      message: 'Task assignment updated successfully',
      data: task,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update task assignment' });
  }
}

async function addTaskComment(req, res) {
  try {
    const { id } = req.params;
    const { text } = req.body;

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check access
    if (req.user.role !== 'admin') {
      const isCreator = task.createdBy.toString() === req.user.userId;
      const isAssignee = task.assignedTo?.toString() === req.user.userId;
      const project = await Project.findById(task.projectId);
      const hasAccessible = (req.user.accessibleProjects || []).includes(task.projectId.toString());
      const isProjectMember = project?.assignedMembers?.includes(req.user.userId);
      if (!isCreator && !isAssignee && !hasAccessible && !isProjectMember) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    await task.addComment(text, req.user.userId);

    await task.populate('comments.author', 'name email avatar');
    await task.populate('assignedTo', 'name email');

    // Notify task assignee about new comment (if not the commenter)
    if (task.assignedTo && task.assignedTo._id.toString() !== req.user.userId) {
      const assignee = await User.findById(task.assignedTo._id);
      if (assignee) {
        await sendEmail({
          to: assignee.email,
          subject: `New comment on task: "${task.title}"`,
          html: `<p>Hello ${assignee.name},</p><p>A new comment was added to the task "${task.title}".</p>`,
          text: `A new comment was added to the task "${task.title}".`,
        });
      }
    }

    return res.json({
      success: true,
      message: 'Comment added successfully',
      data: task,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to add comment' });
  }
}

async function addTaskLink(req, res) {
  try {
    const { id } = req.params;
    const { url, title, description } = req.body;

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Check access similar to comments
    if (req.user.role !== 'admin') {
      const isCreator = task.createdBy.toString() === req.user.userId;
      const isAssignee = task.assignedTo?.toString() === req.user.userId;
      const hasAccessible = (req.user.accessibleProjects || []).includes(task.projectId.toString());
      if (!isCreator && !isAssignee && !hasAccessible) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    await task.addLink(url, title, description);
    await task.populate('createdBy', 'name email avatar');
    await task.populate('assignedTo', 'name email avatar');

    return res.json({ success: true, message: 'Link added successfully', data: task });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to add link' });
  }
}

async function getMyTasks(req, res) {
  try {
    const { page, limit, skip } = getPaginationParams(req);
    const { status, priority } = req.query;

    const query = { assignedTo: req.user.userId };
    if (status) query.status = status;
    if (priority) query.priority = priority;

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate('createdBy', 'name email avatar')
        .populate('projectId', 'name brandId')
        .sort({ dueDate: 1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Tasks retrieved successfully',
      data: tasks,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve tasks' });
  }
}

async function getAssignedByMe(req, res) {
  try {
    const { page, limit, skip } = getPaginationParams(req);
    const { status, priority } = req.query;

    const query = { assignedBy: req.user.userId };
    if (status) query.status = status;
    if (priority) query.priority = priority;

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate('assignedTo', 'name email avatar')
        .populate('projectId', 'name brandId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Tasks retrieved successfully',
      data: tasks,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve tasks' });
  }
}

async function getTasksByStatus(req, res) {
  try {
    const { status } = req.params;
    const { page, limit, skip } = getPaginationParams(req);

    // Build query based on user role
    let query = { status };
    if (req.user.role !== 'admin') {
      if (req.user.role === 'external') {
        query.projectId = { $in: req.user.accessibleProjects || [] };
      } else {
        query.$or = [
          { createdBy: req.user.userId },
          { assignedTo: req.user.userId },
          { projectId: { $in: req.user.accessibleProjects || [] } },
        ];
      }
    }

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate('createdBy', 'name email avatar')
        .populate('assignedTo', 'name email avatar')
        .populate('projectId', 'name brandId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(query),
    ]);

    return res.json({
      success: true,
      message: 'Tasks retrieved successfully',
      data: tasks,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve tasks' });
  }
}

async function bulkUpdateTasks(req, res) {
  try {
    const { taskIds, updates } = req.body;

    if (!Array.isArray(taskIds) || taskIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Task IDs required' });
    }

    // Check permissions for all tasks
    const tasks = await Task.find({ _id: { $in: taskIds } });
    if (tasks.length !== taskIds.length) {
      return res.status(404).json({ success: false, message: 'Some tasks not found' });
    }

    for (const task of tasks) {
      if (req.user.role !== 'admin' && task.createdBy.toString() !== req.user.userId) {
        return res.status(403).json({ success: false, message: `Permission denied for task ${task._id}` });
      }
    }

    const result = await Task.updateMany(
      { _id: { $in: taskIds } },
      { $set: updates }
    );

    return res.json({
      success: true,
      message: `${result.modifiedCount} tasks updated successfully`,
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update tasks' });
  }
}

async function sendTasksEmail(req, res) {
  try {
    const { to, cc, subject, regards, department, employeeId, employeeIds, brandId, projectId } = req.body;
    const userRole = req.user.role;
    const currentUser = await User.findById(req.user.userId).lean();
    
    console.log('📧 sendTasksEmail called:', { 
      to, 
      cc: cc ? 'provided' : 'not provided', 
      subject: subject || 'default', 
      hasRegards: !!regards,
      department: department || 'not provided',
      employeeId: employeeId || 'not provided',
      employeeIds: employeeIds ? `${employeeIds.length} employees` : 'not provided',
      brandId: brandId || 'not provided',
      projectId: projectId || 'not provided',
      userRole
    });
    
    // Validate required fields
    if (!to || (Array.isArray(to) && to.length === 0)) {
      return res.status(400).json({ success: false, message: 'TO email is required' });
    }

    // Build task query based on user role
    let taskQuery = { status: 'in-progress' };
    let targetEmployeeIds = [];
    let allEmployees = []; // Store all employees to show in email even if they have no tasks

    // Add brand and project filters if provided
    if (projectId) {
      taskQuery.projectId = projectId;
      console.log(`📋 Filtering by project: ${projectId}`);
    } else if (brandId) {
      // If brandId is provided but no projectId, filter by brand
      const Project = require('../models/Project');
      const brandProjects = await Project.find({ brandId }).select('_id').lean();
      const projectIds = brandProjects.map(p => p._id);
      if (projectIds.length > 0) {
        taskQuery.projectId = { $in: projectIds };
        console.log(`📋 Filtering by brand: ${brandId}, found ${projectIds.length} projects`);
      } else {
        console.log(`⚠️ No projects found for brand: ${brandId}`);
        return res.status(404).json({ success: false, message: 'No projects found for the selected brand' });
      }
    }

    if (userRole === 'superadmin') {
      // Superadmin: Filter by department if provided, and optionally by selected employees
      if (department) {
        // Get all employees (user, admin, superadmin) in this department
        const deptEmployees = await User.find({ 
          department: department,
          role: { $in: ['user', 'admin', 'superadmin'] } // Get all roles
        }).select('_id name email company department role').lean();
        
        // If specific employees are selected, filter to only those employees
        if (employeeIds && Array.isArray(employeeIds) && employeeIds.length > 0) {
          // Filter to only selected employees
          const selectedEmployees = deptEmployees.filter(emp => employeeIds.includes(emp._id.toString()));
          targetEmployeeIds = selectedEmployees.map(emp => emp._id.toString());
          allEmployees = selectedEmployees;
          taskQuery.assignedTo = { $in: targetEmployeeIds };
          console.log(`📋 Superadmin filtering by department: ${department} and ${targetEmployeeIds.length} selected employees (all roles)`);
        } else {
          // No employees selected - get all employees in department
          targetEmployeeIds = deptEmployees.map(emp => emp._id.toString());
          allEmployees = deptEmployees; // Store all employees
          taskQuery.assignedTo = { $in: targetEmployeeIds };
          console.log(`📋 Superadmin filtering by department: ${department}, found ${targetEmployeeIds.length} employees (all roles)`);
        }
      } else {
        // If no department specified, get all employees (all roles) and their in-progress tasks
        const allEmployeesList = await User.find({ 
          role: { $in: ['user', 'admin', 'superadmin'] }
        }).select('_id name email company department role').lean();
        
        // If specific employees are selected, filter to only those employees
        if (employeeIds && Array.isArray(employeeIds) && employeeIds.length > 0) {
          const selectedEmployees = allEmployeesList.filter(emp => employeeIds.includes(emp._id.toString()));
          targetEmployeeIds = selectedEmployees.map(emp => emp._id.toString());
          allEmployees = selectedEmployees;
          taskQuery.assignedTo = { $in: targetEmployeeIds };
          console.log(`📋 Superadmin filtering by ${targetEmployeeIds.length} selected employees (all roles)`);
        } else {
          targetEmployeeIds = allEmployeesList.map(emp => emp._id.toString());
          allEmployees = allEmployeesList;
          taskQuery.assignedTo = { $in: targetEmployeeIds };
          console.log(`📋 Superadmin getting all employees (all roles), found ${targetEmployeeIds.length} employees`);
        }
      }
    } else if (userRole === 'admin') {
      // Admin: Filter by selected employees OR all employees in their department
      if (employeeIds && Array.isArray(employeeIds) && employeeIds.length > 0) {
        // Multiple employees selected - get all roles
        const selectedEmployees = await User.find({ 
          _id: { $in: employeeIds },
          role: { $in: ['user', 'admin', 'superadmin'] } // Get all roles
        }).select('_id name email company department role').lean();
        
        targetEmployeeIds = selectedEmployees.map(emp => emp._id.toString());
        allEmployees = selectedEmployees;
        taskQuery.assignedTo = { $in: targetEmployeeIds };
        console.log(`📋 Admin filtering by ${targetEmployeeIds.length} selected employees (all roles)`);
      } else if (employeeId) {
        // Single employee selected (backward compatibility) - get all roles
        const singleEmployee = await User.findOne({ 
          _id: employeeId,
          role: { $in: ['user', 'admin', 'superadmin'] }
        }).select('_id name email company department role').lean();
        
        if (!singleEmployee) {
          return res.status(404).json({ success: false, message: 'Employee not found' });
        }
        
        targetEmployeeIds = [employeeId];
        allEmployees = [singleEmployee];
        taskQuery.assignedTo = employeeId;
        console.log(`📋 Admin filtering by single employee: ${employeeId}`);
      } else {
        // No employees selected - get all employees (all roles) in admin's department
        const deptEmployees = await User.find({ 
          department: currentUser?.department || null,
          role: { $in: ['user', 'admin', 'superadmin'] } // Get all roles
        }).select('_id name email company department role').lean();
        
        targetEmployeeIds = deptEmployees.map(emp => emp._id.toString());
        allEmployees = deptEmployees; // Store all employees
        taskQuery.assignedTo = { $in: targetEmployeeIds };
        console.log(`📋 Admin filtering by own department: ${currentUser?.department}, found ${targetEmployeeIds.length} employees (all roles)`);
      }
    } else {
      // Regular user: Only their own tasks
      const singleUser = await User.findById(req.user.userId).select('_id name email company department role').lean();
      
      if (!singleUser) {
        return res.status(403).json({ success: false, message: 'User not found' });
      }
      
      allEmployees = [singleUser];
      targetEmployeeIds = [req.user.userId];
      taskQuery.assignedTo = req.user.userId;
      console.log(`📋 User filtering by own tasks`);
    }

    // Get in-progress tasks based on query
    let tasks = await Task.find(taskQuery)
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email employeeId company department role')
      .populate({
        path: 'projectId',
        select: 'name brandId company department',
        populate: {
          path: 'brandId',
          select: 'name'
        }
      })
      .sort({ dueDate: 1, createdAt: -1 })
      .lean();

    // Filter tasks to ensure assignedTo matches department/company (allow all roles: user, admin, superadmin)
    tasks = tasks.filter(task => {
      const assignedToUser = task.assignedTo;
      
      // Must have assignedTo
      if (!assignedToUser) return false;
      
      // Allow all roles: user, admin, superadmin
      if (!['user', 'admin', 'superadmin'].includes(assignedToUser.role)) {
        console.log(`⚠️ Filtering out task ${task._id} - assignedTo has invalid role: ${assignedToUser.role}`);
        return false;
      }
      
      // If department is specified, verify it matches
      if (userRole === 'superadmin' && department) {
        const taskDepartment = assignedToUser.department || task.department;
        if (taskDepartment && taskDepartment.trim().toLowerCase() !== department.trim().toLowerCase()) {
          console.log(`⚠️ Filtering out task ${task._id} - department mismatch: ${taskDepartment} vs ${department}`);
          return false;
        }
      }
      
      // If admin, verify department matches
      if (userRole === 'admin' && !employeeIds && !employeeId) {
        const taskDepartment = assignedToUser.department || task.department;
        const adminDepartment = currentUser?.department;
        if (taskDepartment && adminDepartment && taskDepartment.trim().toLowerCase() !== adminDepartment.trim().toLowerCase()) {
          console.log(`⚠️ Filtering out task ${task._id} - department mismatch: ${taskDepartment} vs ${adminDepartment}`);
          return false;
        }
      }
      
      return true;
    });

    // If no tasks found but we have employees, still show them with 0 tasks
    if ((!tasks || tasks.length === 0) && allEmployees.length === 0) {
      console.log('⚠️ No in-progress tasks found for the specified filters');
      return res.status(404).json({ success: false, message: 'No in-progress tasks found for the specified criteria' });
    }

    console.log(`✅ Found ${tasks.length} in-progress task(s) for email from ${allEmployees.length} employee(s) (all roles: user, admin, superadmin)`);

    // Initialize all employees in tasksByEmployee (even if they have no tasks)
    const tasksByEmployee = {};
    allEmployees.forEach(emp => {
      const empId = emp._id.toString();
      tasksByEmployee[empId] = {
        name: emp.name || 'Unknown',
        email: emp.email || '',
        tasks: []
      };
    });

    // Group tasks by employee
    tasks.forEach(task => {
      const employeeId = task.assignedTo?._id?.toString() || task.assignedTo?.toString();
      const employeeName = task.assignedTo?.name || 'Unknown';
      const employeeEmail = task.assignedTo?.email || '';
      
      if (!tasksByEmployee[employeeId]) {
        tasksByEmployee[employeeId] = {
          name: employeeName,
          email: employeeEmail,
          tasks: []
        };
      }
      tasksByEmployee[employeeId].tasks.push(task);
    });

    // Build HTML with employee sections
    const formatDate = (date) => {
      if (!date) return 'N/A';
      return new Date(date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    };

    const employeeSections = Object.values(tasksByEmployee).map((employee, empIndex) => {
      let tasksContent = '';
      
      if (employee.tasks.length === 0) {
        tasksContent = `
          <div style="padding: 20px; text-align: center; background-color: #fef3c7; border-radius: 4px; margin: 15px 0;">
            <p style="color: #92400e; margin: 0; font-style: italic;">No in-progress tasks assigned</p>
          </div>
        `;
      } else {
        tasksContent = `
          <table style="width: 100%; border-collapse: collapse; margin: 15px 0; font-family: Arial, sans-serif;">
            <thead>
              <tr style="background-color: #f3f4f6;">
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Brand</th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Project</th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Task Title</th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Priority</th>
                <th style="border: 1px solid #ddd; padding: 12px; text-align: left;">Due Date</th>
              </tr>
            </thead>
            <tbody>
              ${employee.tasks.map((task, index) => `
                <tr style="background-color: ${index % 2 === 0 ? '#ffffff' : '#f9fafb'};">
                  <td style="border: 1px solid #ddd; padding: 12px;">${task.projectId?.brandId?.name || 'N/A'}</td>
                  <td style="border: 1px solid #ddd; padding: 12px;">${task.projectId?.name || 'N/A'}</td>
                  <td style="border: 1px solid #ddd; padding: 12px;">${task.title || 'N/A'}</td>
                  <td style="border: 1px solid #ddd; padding: 12px; text-transform: capitalize;">${task.priority || 'N/A'}</td>
                  <td style="border: 1px solid #ddd; padding: 12px;">${formatDate(task.dueDate)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
      }

      return `
        <div style="margin-bottom: 30px; padding: 20px; background-color: #f9fafb; border-left: 4px solid #3b82f6; border-radius: 4px;">
          <h2 style="color: #1e40af; margin-top: 0; margin-bottom: 10px;">
            ${employee.name} ${employee.email ? `(${employee.email})` : ''}
          </h2>
          <p style="color: #6b7280; margin-bottom: 15px; font-size: 14px;">
            Total Tasks: <strong>${employee.tasks.length}</strong>
          </p>
          ${tasksContent}
        </div>
      `;
    }).join('');

    const totalEmployees = Object.keys(tasksByEmployee).length;

    const emailSubject = subject || `In-Progress Tasks Report - ${totalEmployees} Employee${totalEmployees > 1 ? 's' : ''}, ${tasks.length} Task${tasks.length > 1 ? 's' : ''}`;
    
    const emailHtml = `
      <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .header { background-color: #3b82f6; color: white; padding: 20px; text-align: center; }
            .content { padding: 20px; }
            .footer { padding: 20px; border-top: 2px solid #e5e7eb; margin-top: 20px; }
            .summary { background-color: #eff6ff; padding: 15px; border-radius: 4px; margin-bottom: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>In-Progress Tasks Report</h1>
          </div>
          <div class="content">
            <div class="summary">
              <p><strong>Total Employees:</strong> ${totalEmployees}</p>
              <p><strong>Total Tasks:</strong> ${tasks.length}</p>
            </div>
            
            ${employeeSections}
          </div>
          <div class="footer">
            ${regards ? `<p>${regards}</p>` : ''}
            <p>Best regards,<br/>Project Tracker System</p>
          </div>
        </body>
      </html>
    `;

    // Build text version grouped by employee
    const textSections = Object.values(tasksByEmployee).map((employee) => {
      let employeeTasks = '';
      
      if (employee.tasks.length === 0) {
        employeeTasks = '   No in-progress tasks assigned';
      } else {
        employeeTasks = employee.tasks.map((task, index) => 
          `   ${index + 1}. ${task.title || 'N/A'}
      Project: ${task.projectId?.name || 'N/A'}
      Brand: ${task.projectId?.brandId?.name || 'N/A'}
      Priority: ${task.priority || 'N/A'}
      Due Date: ${formatDate(task.dueDate)}`
        ).join('\n');
      }

      return `
${employee.name} ${employee.email ? `(${employee.email})` : ''} - ${employee.tasks.length} Task(s):
${employeeTasks}
`;
    }).join('\n');

    const emailText = `
In-Progress Tasks Report

Total Employees: ${totalEmployees}
Total Tasks: ${tasks.length}

${textSections}

${regards ? regards + '\n\n' : ''}
Best regards,
Project Tracker System
    `;

    // Send email
    const toEmails = Array.isArray(to) ? to : [to];
    const ccEmails = cc ? (Array.isArray(cc) ? cc : [cc]) : [];
    
    console.log(`📧 Sending email to ${toEmails.length} recipient(s), CC: ${ccEmails.length}`);
    
    const result = await sendEmail({
      to: toEmails,
      cc: ccEmails.length > 0 ? ccEmails : undefined,
      subject: emailSubject,
      html: emailHtml,
      text: emailText,
    });

    if (result.accepted && result.accepted.length > 0) {
      console.log(`✅ Email sent successfully to: ${result.accepted.join(', ')}`);
      return res.json({
        success: true,
        message: `Email sent successfully to ${result.accepted.length} recipient(s)`,
        data: { 
          tasksCount: tasks.length,
          accepted: result.accepted,
          rejected: result.rejected || []
        },
      });
    } else {
      const rejected = result.rejected || toEmails;
      console.error(`❌ Email failed to send. Rejected: ${rejected.join(', ')}`);
      return res.status(500).json({
        success: false,
        message: `Failed to send email. Please check email configuration. Rejected: ${rejected.join(', ')}`,
        data: { rejected },
      });
    }
  } catch (error) {
    console.error('Send tasks email error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send tasks email', error: error.message });
  }
}

module.exports = {
  getTasksByProject,
  getTaskById,
  createTask,
  updateTask,
  deleteTask,
  updateTaskStatus,
  assignTask,
  addTaskComment,
  addTaskLink,
  getMyTasks,
  getTasksByStatus,
  bulkUpdateTasks,
  getAssignedByMe,
  sendTasksEmail,
};
