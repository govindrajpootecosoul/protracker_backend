const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, index: true },
    company: { type: String, required: true, trim: true, index: true },
    description: { type: String, default: null, maxlength: 500 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

departmentSchema.index({ company: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Department', departmentSchema);



