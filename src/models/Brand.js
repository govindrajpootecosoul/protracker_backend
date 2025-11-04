const mongoose = require('mongoose');

const brandSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Brand name is required'],
      trim: true,
      minlength: [2, 'Brand name must be at least 2 characters'],
      maxlength: [100, 'Brand name cannot exceed 100 characters'],
      index: true,
    },
    logo: {
      type: String,
      default: null,
    },
    description: {
      type: String,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
      default: null,
    },
    company: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    department: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator is required'],
      // Note: Indexed via compound index { createdBy: 1, status: 1 } below
    },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Indexes for performance
brandSchema.index({ createdBy: 1, status: 1 });
brandSchema.index({ members: 1 });
brandSchema.index({ name: 'text' }); // Text search index

// Virtual for member count
brandSchema.virtual('memberCount').get(function () {
  return this.members ? this.members.length : 0;
});

// Virtual for projects (populated)
brandSchema.virtual('projects', {
  ref: 'Project',
  localField: '_id',
  foreignField: 'brandId',
});

// Virtual for project count
brandSchema.virtual('projectCount', {
  ref: 'Project',
  localField: '_id',
  foreignField: 'brandId',
  count: true,
});

// Pre-save hook to ensure creator is in members array
brandSchema.pre('save', async function (next) {
  if (this.isNew && this.createdBy) {
    if (!this.members || !this.members.includes(this.createdBy)) {
      this.members = this.members || [];
      if (!this.members.some((id) => id.toString() === this.createdBy.toString())) {
        this.members.push(this.createdBy);
      }
    }
  }
  next();
});

// Method to add member
brandSchema.methods.addMember = function (userId) {
  if (!this.members.includes(userId)) {
    this.members.push(userId);
  }
  return this.save();
};

// Method to remove member
brandSchema.methods.removeMember = function (userId) {
  this.members = this.members.filter((id) => id.toString() !== userId.toString());
  return this.save();
};

// Method to check if user is member
brandSchema.methods.isMember = function (userId) {
  return this.members.some((id) => id.toString() === userId.toString());
};

// Static method to find active brands
brandSchema.statics.findActive = function () {
  return this.find({ status: 'active' });
};

const Brand = mongoose.model('Brand', brandSchema);

module.exports = Brand;
