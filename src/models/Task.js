const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: [true, 'Comment text is required'],
      maxlength: [2000, 'Comment cannot exceed 2000 characters'],
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Comment author is required'],
    },
  },
  {
    timestamps: true,
  }
);

const linkSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, 'Link URL is required'],
      match: [
        /^https?:\/\/.+/,
        'Please provide a valid URL (must start with http:// or https://)',
      ],
    },
    title: {
      type: String,
      trim: true,
      maxlength: [200, 'Link title cannot exceed 200 characters'],
    },
    description: {
      type: String,
      maxlength: [500, 'Link description cannot exceed 500 characters'],
    },
  },
  {
    timestamps: true,
  }
);

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      minlength: [2, 'Task title must be at least 2 characters'],
      maxlength: [200, 'Task title cannot exceed 200 characters'],
      index: true,
    },
    description: {
      type: String,
      maxlength: [5000, 'Description cannot exceed 5000 characters'],
      default: null,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: [true, 'Project is required'],
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator is required'],
      index: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assignedByName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 200,
    },
    assignedToName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 200,
    },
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
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
      index: true,
    },
    status: {
      type: String,
      enum: [
        'yts',
        'in-progress',
        'on-hold',
        'completed',
        'recurring',
        'ad-hoc',
        'cancelled',
        'under-review',
      ],
      default: 'yts',
      index: true,
    },
    isRecurring: {
      type: Boolean,
      default: false,
    },
    recurringType: {
      type: String,
      enum: ['daily', 'weekly', 'monthly'],
      default: null,
      validate: {
        validator: function (value) {
          if (this.isRecurring && !value) {
            return false;
          }
          return true;
        },
        message: 'Recurring type is required when task is recurring',
      },
    },
    dueDate: {
      type: Date,
      default: null,
      index: true,
    },
    comments: [commentSchema],
    links: [linkSchema],
    attachments: [
      {
        type: String,
        match: [/^https?:\/\/.+/, 'Attachment must be a valid URL'],
      },
    ],
    estimatedHours: {
      type: Number,
      min: [0, 'Estimated hours cannot be negative'],
      default: null,
    },
    actualHours: {
      type: Number,
      min: [0, 'Actual hours cannot be negative'],
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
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
taskSchema.index({ projectId: 1, status: 1 });
taskSchema.index({ assignedTo: 1, status: 1 });
// Note: createdBy index already defined inline with index: true
// Note: dueDate index already defined inline with index: true (keep compound index below)
taskSchema.index({ priority: 1, status: 1 });
taskSchema.index({ isRecurring: 1, recurringType: 1 });
taskSchema.index({ title: 'text', description: 'text' }); // Text search index
taskSchema.index({ status: 1, dueDate: 1 }); // Compound index for queries (this is OK)

// Virtual for project (populated)
taskSchema.virtual('project', {
  ref: 'Project',
  localField: 'projectId',
  foreignField: '_id',
  justOne: true,
});

// Virtual for assignee (populated)
taskSchema.virtual('assignee', {
  ref: 'User',
  localField: 'assignedTo',
  foreignField: '_id',
  justOne: true,
});

// Virtual for creator (populated)
taskSchema.virtual('creator', {
  ref: 'User',
  localField: 'createdBy',
  foreignField: '_id',
  justOne: true,
});

// Virtual for comment count
taskSchema.virtual('commentCount').get(function () {
  return this.comments ? this.comments.length : 0;
});

// Virtual for overdue check
taskSchema.virtual('isOverdue').get(function () {
  if (!this.dueDate || this.status === 'completed' || this.status === 'cancelled') {
    return false;
  }
  return new Date() > this.dueDate;
});

// Virtual for time difference
taskSchema.virtual('hoursDifference').get(function () {
  if (!this.estimatedHours || !this.actualHours) {
    return null;
  }
  return this.actualHours - this.estimatedHours;
});

// Method to add comment
taskSchema.methods.addComment = function (text, authorId) {
  this.comments.push({
    text,
    author: authorId,
  });
  return this.save();
};

// Method to add link
taskSchema.methods.addLink = function (url, title, description) {
  this.links.push({
    url,
    title,
    description,
  });
  return this.save();
};

// Method to add attachment
taskSchema.methods.addAttachment = function (url) {
  if (!this.attachments.includes(url)) {
    this.attachments.push(url);
  }
  return this.save();
};

// Pre-save hook to set completedAt when status changes to completed
taskSchema.pre('save', async function (next) {
  if (this.isModified('status') && this.status === 'completed' && !this.completedAt) {
    this.completedAt = new Date();
    
    // Auto-update project progress
    const Project = mongoose.model('Project');
    try {
      const project = await Project.findById(this.projectId);
      if (project) {
        await project.calculateProgress();
      }
    } catch (error) {
      // Continue even if progress update fails
    }
  } else if (this.isModified('status') && this.status !== 'completed' && this.completedAt) {
    this.completedAt = null;
    
    // Auto-update project progress
    const Project = mongoose.model('Project');
    try {
      const project = await Project.findById(this.projectId);
      if (project) {
        await project.calculateProgress();
      }
    } catch (error) {
      // Continue even if progress update fails
    }
  }
  next();
});

// Post-save hook to update project progress
taskSchema.post('save', async function () {
  if (this.isModified('status')) {
    const Project = mongoose.model('Project');
    try {
      const project = await Project.findById(this.projectId);
      if (project) {
        await project.calculateProgress();
      }
    } catch (error) {
      // Continue even if progress update fails
    }
  }
});

// Post-remove hook to update project progress
taskSchema.post('findOneAndDelete', async function (doc) {
  if (doc) {
    const Project = mongoose.model('Project');
    try {
      const project = await Project.findById(doc.projectId);
      if (project) {
        await project.calculateProgress();
      }
    } catch (error) {
      // Continue even if progress update fails
    }
  }
});

// Static method to find by status
taskSchema.statics.findByStatus = function (status) {
  return this.find({ status });
};

// Static method to find overdue tasks
taskSchema.statics.findOverdue = function () {
  return this.find({
    dueDate: { $lt: new Date() },
    status: { $nin: ['completed', 'cancelled'] },
  });
};

// Static method to find by priority
taskSchema.statics.findByPriority = function (priority) {
  return this.find({ priority });
};

const Task = mongoose.model('Task', taskSchema);

module.exports = Task;
