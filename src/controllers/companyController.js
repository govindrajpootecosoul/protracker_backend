const User = require('../models/User');

async function listCompanies(req, res) {
  try {
    // Fetch distinct companies from User table
    const companies = await User.distinct('company', { company: { $ne: null, $ne: '' } });
    console.log('📋 Companies from DB:', companies);
    
    // Format as array of objects with name field
    const formatted = companies
      .filter((c) => c && c.trim())
      .map((name) => ({ name, _id: name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    
    console.log('✅ Formatted companies:', formatted);
    return res.json({ success: true, message: 'Companies fetched', data: formatted });
  } catch (e) {
    console.error('❌ Error fetching companies:', e);
    return res.status(500).json({ success: false, message: 'Failed to fetch companies', error: e.message });
  }
}

async function createCompany(req, res) {
  // Companies are stored in User table, not created separately
  // This endpoint can remain for backward compatibility but won't create a separate collection entry
  return res.status(400).json({ success: false, message: 'Companies are managed through user records' });
}

module.exports = { listCompanies, createCompany };



