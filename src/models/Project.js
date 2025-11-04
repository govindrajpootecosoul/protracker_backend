const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Project name is required'],
      trim: true,
      minlength: [2, 'Project name must be at least 2 characters'],
      maxlength: [200, 'Project name cannot exceed 200 characters'],
      index: true,
    },
    description: {
      type: String,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
      default: null,
    },
    brandId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Brand',
      required: [true, 'Brand is required'],
      index: true,
    },
    startDate: {
      type: Date,
      default: null,
    },
    endDate: {
      type: Date,
      default: null,
      validate: {
        validator: function (value) {
          if (!value || !this.startDate) return true;
          return value >= this.startDate;
        },
        message: 'End date must be after start date',
      },
    },
    status: {
      type: String,
      enum: ['planning', 'active', 'on-hold', 'completed', 'cancelled'],
      default: 'planning',
      index: true,
    },
    progress: {
      type: Number,
      min: [0, 'Progress cannot be less than 0'],
      max: [100, 'Progress cannot exceed 100'],
      default: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator is required'],
      index: true,
    },
    assignedMembers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    company: {
      type: String,
      default: null,
      trim: true,
    },
    department: {
      type: String,
      default: null,
      trim: true,
    },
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
projectSchema.index({ brandId: 1, status: 1 });
// Note: createdBy index already defined inline with index: true
projectSchema.index({ assignedMembers: 1 });
projectSchema.index({ status: 1, progress: 1 });
projectSchema.index({ name: 'text' }); // Text search index

// Virtual for task count
projectSchema.virtual('taskCount', {
  ref: 'Task',
  localField: '_id',
  foreignField: 'projectId',
  count: true,
});

// Virtual for tasks
projectSchema.virtual('tasks', {
  ref: 'Task',
  localField: '_id',
  foreignField: 'projectId',
});

// Virtual for completed task count
projectSchema.virtual('completedTaskCount', {
  ref: 'Task',
  localField: '_id',
  foreignField: 'projectId',
  count: true,
  match: { status: 'completed' },
});

// Virtual for member count
projectSchema.virtual('memberCount').get(function () {
  return this.assignedMembers ? this.assignedMembers.length : 0;
});

// Virtual for brand (populated)
projectSchema.virtual('brand', {
  ref: 'Brand',
  localField: 'brandId',
  foreignField: '_id',
  justOne: true,
});

// Method to calculate progress from tasks
projectSchema.methods.calculateProgress = async function () {
  const Task = mongoose.model('Task');
  const tasks = await Task.find({ projectId: this._id });
  
  if (tasks.length === 0) {
    this.progress = 0;
    return 0;
  }

  const completedTasks = tasks.filter((task) => task.status === 'completed');
  const newProgress = Math.round((completedTasks.length / tasks.length) * 100);
  
  this.progress = newProgress;
  await this.save();
  
  return newProgress;
};

// Method to add member
projectSchema.methods.addMember = function (userId) {
  if (!this.assignedMembers.includes(userId)) {
    this.assignedMembers.push(userId);
  }
  return this.save();
};

// Method to remove member
projectSchema.methods.removeMember = function (userId) {
  this.assignedMembers = this.assignedMembers.filter(
    (id) => id.toString() !== userId.toString()
  );
  return this.save();
};

// Method to check if user is member
projectSchema.methods.isMember = function (userId) {
  return this.assignedMembers.some((id) => id.toString() === userId.toString());
};

// Pre-save hook to ensure creator is in assignedMembers
projectSchema.pre('save', async function (next) {
  if (this.isNew && this.createdBy) {
    if (!this.assignedMembers || !this.assignedMembers.includes(this.createdBy)) {
      this.assignedMembers = this.assignedMembers || [];
      if (!this.assignedMembers.some((id) => id.toString() === this.createdBy.toString())) {
        this.assignedMembers.push(this.createdBy);
      }
    }
  }
  next();
});

// Static method to find by status
projectSchema.statics.findByStatus = function (status) {
  return this.find({ status });
};

const Project = mongoose.model('Project', projectSchema);

module.exports = Project;
