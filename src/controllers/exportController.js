const Project = require('../models/Project');
const Task = require('../models/Task');
const Brand = require('../models/Brand');

// Helper to build role-based queries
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

function buildBrandQuery(user) {
  if (user.role === 'admin') return {};
  return {
    $or: [{ createdBy: user.userId }, { members: user.userId }],
  };
}

// Convert array to CSV
function arrayToCSV(data, headers) {
  const headerRow = headers.join(',');
  const rows = data.map((row) =>
    headers
      .map((header) => {
        const value = row[header] || '';
        // Escape commas and quotes in CSV
        if (typeof value === 'string' && (value.includes(',') || value.includes('"') || value.includes('\n'))) {
          return `"${value.replace(/"/g, '""')}"`;
        }
        return value;
      })
      .join(',')
  );
  return [headerRow, ...rows].join('\n');
}

async function exportProjectsCSV(req, res) {
  try {
    const { brandId } = req.query;
    const query = buildProjectQuery(req.user);
    if (brandId) query.brandId = brandId;

    const projects = await Project.find(query)
      .populate('brandId', 'name')
      .populate('createdBy', 'name email')
      .lean();

    const csvData = projects.map((project) => ({
      Name: project.name,
      Description: project.description || '',
      Brand: project.brandId?.name || 'N/A',
      Status: project.status,
      Progress: `${project.progress}%`,
      'Start Date': project.startDate ? new Date(project.startDate).toLocaleDateString() : '',
      'End Date': project.endDate ? new Date(project.endDate).toLocaleDateString() : '',
      'Created By': project.createdBy?.name || 'N/A',
      'Created At': new Date(project.createdAt).toLocaleDateString(),
    }));

    const headers = ['Name', 'Description', 'Brand', 'Status', 'Progress', 'Start Date', 'End Date', 'Created By', 'Created At'];
    const csv = arrayToCSV(csvData, headers);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=projects_${Date.now()}.csv`);
    res.send(csv);
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Export failed' });
  }
}

async function exportTasksCSV(req, res) {
  try {
    const { projectId, status } = req.query;
    const query = buildTaskQuery(req.user);
    if (projectId) query.projectId = projectId;
    if (status) query.status = status;

    const tasks = await Task.find(query)
      .populate('projectId', 'name')
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email')
      .lean();

    const csvData = tasks.map((task) => ({
      Title: task.title,
      Description: task.description || '',
      Project: task.projectId?.name || 'N/A',
      Status: task.status,
      Priority: task.priority,
      'Assigned To': task.assignedTo?.name || 'Unassigned',
      'Created By': task.createdBy?.name || 'N/A',
      'Due Date': task.dueDate ? new Date(task.dueDate).toLocaleDateString() : '',
      'Estimated Hours': task.estimatedHours || '',
      'Actual Hours': task.actualHours || '',
      'Created At': new Date(task.createdAt).toLocaleDateString(),
    }));

    const headers = [
      'Title',
      'Description',
      'Project',
      'Status',
      'Priority',
      'Assigned To',
      'Created By',
      'Due Date',
      'Estimated Hours',
      'Actual Hours',
      'Created At',
    ];
    const csv = arrayToCSV(csvData, headers);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=tasks_${Date.now()}.csv`);
    res.send(csv);
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Export failed' });
  }
}

async function exportBrandsCSV(req, res) {
  try {
    const query = buildBrandQuery(req.user);

    const brands = await Brand.find(query)
      .populate('createdBy', 'name email')
      .lean();

    const csvData = brands.map((brand) => ({
      Name: brand.name,
      Description: brand.description || '',
      Status: brand.status,
      'Created By': brand.createdBy?.name || 'N/A',
      'Member Count': brand.members?.length || 0,
      'Created At': new Date(brand.createdAt).toLocaleDateString(),
    }));

    const headers = ['Name', 'Description', 'Status', 'Created By', 'Member Count', 'Created At'];
    const csv = arrayToCSV(csvData, headers);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=brands_${Date.now()}.csv`);
    res.send(csv);
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Export failed' });
  }
}

// JSON export (lighter alternative to CSV)
async function exportProjectsJSON(req, res) {
  try {
    const { brandId } = req.query;
    const query = buildProjectQuery(req.user);
    if (brandId) query.brandId = brandId;

    const projects = await Project.find(query)
      .populate('brandId', 'name')
      .populate('createdBy', 'name email')
      .populate('assignedMembers', 'name email')
      .lean();

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=projects_${Date.now()}.json`);
    res.json({ success: true, data: projects });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Export failed' });
  }
}

async function exportTasksJSON(req, res) {
  try {
    const { projectId, status } = req.query;
    const query = buildTaskQuery(req.user);
    if (projectId) query.projectId = projectId;
    if (status) query.status = status;

    const tasks = await Task.find(query)
      .populate('projectId', 'name')
      .populate('createdBy', 'name email')
      .populate('assignedTo', 'name email')
      .lean();

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=tasks_${Date.now()}.json`);
    res.json({ success: true, data: tasks });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Export failed' });
  }
}

module.exports = {
  exportProjectsCSV,
  exportTasksCSV,
  exportBrandsCSV,
  exportProjectsJSON,
  exportTasksJSON,
};

