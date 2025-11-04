const User = require('../models/User');

async function listDepartments(req, res) {
  try {
    const { company } = req.query;
    console.log('📋 Fetching departments for company:', company);
    
    // Fetch distinct departments from User table, filtered by company if provided
    const filter = company ? { company, department: { $ne: null, $ne: '' } } : { department: { $ne: null, $ne: '' } };
    console.log('🔍 Filter used:', filter);
    
    const departments = await User.distinct('department', filter);
    console.log('📋 Departments from DB:', departments);
    
    // Format as array of objects with name field
    const formatted = departments
      .filter((d) => d && d.trim())
      .map((name) => ({ name, _id: name, company: company || null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    
    console.log('✅ Formatted departments:', formatted);
    return res.json({ success: true, message: 'Departments fetched', data: formatted });
  } catch (e) {
    console.error('❌ Error fetching departments:', e);
    return res.status(500).json({ success: false, message: 'Failed to fetch departments', error: e.message });
  }
}

async function createDepartment(req, res) {
  // Departments are stored in User table, not created separately
  // This endpoint can remain for backward compatibility but won't create a separate collection entry
  return res.status(400).json({ success: false, message: 'Departments are managed through user records' });
}

module.exports = { listDepartments, createDepartment };



