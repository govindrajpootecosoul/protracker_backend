const { sendEmail } = require('./sendEmail');

// Weekly task summary email
async function sendWeeklyTaskSummary(user, tasksData) {
  const { completedTasks, inProgressTasks, overdueTasks, totalTasks, upcomingDeadlines } = tasksData;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Weekly Task Summary</h2>
      <p>Hello ${user.name},</p>
      <p>Here's your weekly task summary:</p>
      
      <div style="background: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
        <h3 style="margin-top: 0;">Task Overview</h3>
        <ul style="list-style: none; padding: 0;">
          <li style="padding: 5px 0;"><strong>Total Tasks:</strong> ${totalTasks}</li>
          <li style="padding: 5px 0;"><strong>Completed:</strong> <span style="color: #28a745;">${completedTasks}</span></li>
          <li style="padding: 5px 0;"><strong>In Progress:</strong> <span style="color: #007bff;">${inProgressTasks}</span></li>
          <li style="padding: 5px 0;"><strong>Overdue:</strong> <span style="color: #dc3545;">${overdueTasks}</span></li>
        </ul>
      </div>

      ${upcomingDeadlines.length > 0 ? `
        <div style="background: #fff3cd; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <h3 style="margin-top: 0;">Upcoming Deadlines</h3>
          <ul>
            ${upcomingDeadlines.map((task) => `<li>${task.title} - Due: ${new Date(task.dueDate).toLocaleDateString()}</li>`).join('')}
          </ul>
        </div>
      ` : ''}

      <p style="margin-top: 20px;">
        <a href="${process.env.FRONTEND_URL}/dashboard" style="background: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block;">
          View Dashboard
        </a>
      </p>
    </div>
  `;

  const text = `
    Weekly Task Summary
    
    Total Tasks: ${totalTasks}
    Completed: ${completedTasks}
    In Progress: ${inProgressTasks}
    Overdue: ${overdueTasks}
    
    ${upcomingDeadlines.length > 0 ? `Upcoming Deadlines:\n${upcomingDeadlines.map((t) => `- ${t.title} (${new Date(t.dueDate).toLocaleDateString()})`).join('\n')}` : ''}
    
    View your dashboard: ${process.env.FRONTEND_URL}/dashboard
  `;

  await sendEmail({
    to: user.email,
    subject: 'Weekly Task Summary - Project Tracker',
    html,
    text,
  });
}

// Task deadline reminder email
async function sendDeadlineReminder(user, task) {
  const projectName = task.projectId?.name || 'Unknown Project';
  const daysUntilDeadline = Math.ceil((new Date(task.dueDate) - new Date()) / (1000 * 60 * 60 * 24));

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #dc3545;">Deadline Reminder</h2>
      <p>Hello ${user.name},</p>
      <p>This is a reminder that you have an upcoming task deadline:</p>
      
      <div style="background: #fff3cd; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #ffc107;">
        <h3 style="margin-top: 0;">${task.title}</h3>
        <p><strong>Project:</strong> ${projectName}</p>
        <p><strong>Due Date:</strong> ${new Date(task.dueDate).toLocaleDateString()}</p>
        <p><strong>Days Remaining:</strong> ${daysUntilDeadline} ${daysUntilDeadline === 1 ? 'day' : 'days'}</p>
        ${task.description ? `<p><strong>Description:</strong> ${task.description}</p>` : ''}
        <p><strong>Priority:</strong> <span style="text-transform: capitalize;">${task.priority}</span></p>
      </div>

      <p style="margin-top: 20px;">
        <a href="${process.env.FRONTEND_URL}/tasks/${task._id}" style="background: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block;">
          View Task
        </a>
      </p>
    </div>
  `;

  const text = `
    Deadline Reminder
    
    Task: ${task.title}
    Project: ${projectName}
    Due Date: ${new Date(task.dueDate).toLocaleDateString()}
    Days Remaining: ${daysUntilDeadline}
    Priority: ${task.priority}
    
    View task: ${process.env.FRONTEND_URL}/tasks/${task._id}
  `;

  await sendEmail({
    to: user.email,
    subject: `Deadline Reminder: ${task.title}`,
    html,
    text,
  });
}

// Task assignment email with enhanced template
async function sendTaskAssignmentEmail(user, task, project) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">New Task Assignment</h2>
      <p>Hello ${user.name},</p>
      <p>You have been assigned a new task:</p>
      
      <div style="background: #f8f9fa; padding: 20px; border-radius: 5px; margin: 20px 0;">
        <h3 style="margin-top: 0; color: #007bff;">${task.title}</h3>
        <p><strong>Project:</strong> ${project?.name || 'N/A'}</p>
        <p><strong>Status:</strong> <span style="text-transform: capitalize;">${task.status}</span></p>
        <p><strong>Priority:</strong> <span style="text-transform: capitalize; font-weight: bold; color: ${
          task.priority === 'high' ? '#dc3545' : task.priority === 'medium' ? '#ffc107' : '#28a745'
        };">${task.priority}</span></p>
        ${task.dueDate ? `<p><strong>Due Date:</strong> ${new Date(task.dueDate).toLocaleDateString()}</p>` : ''}
        ${task.estimatedHours ? `<p><strong>Estimated Hours:</strong> ${task.estimatedHours}</p>` : ''}
        ${task.description ? `<div style="margin-top: 15px;"><strong>Description:</strong><p>${task.description}</p></div>` : ''}
      </div>

      <p style="margin-top: 20px;">
        <a href="${process.env.FRONTEND_URL}/tasks/${task._id}" style="background: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block;">
          View Task Details
        </a>
      </p>
    </div>
  `;

  const text = `
    New Task Assignment
    
    Task: ${task.title}
    Project: ${project?.name || 'N/A'}
    Status: ${task.status}
    Priority: ${task.priority}
    ${task.dueDate ? `Due Date: ${new Date(task.dueDate).toLocaleDateString()}` : ''}
    ${task.estimatedHours ? `Estimated Hours: ${task.estimatedHours}` : ''}
    
    ${task.description || ''}
    
    View task: ${process.env.FRONTEND_URL}/tasks/${task._id}
  `;

  await sendEmail({
    to: user.email,
    subject: `New Task: ${task.title}`,
    html,
    text,
  });
}

module.exports = {
  sendWeeklyTaskSummary,
  sendDeadlineReminder,
  sendTaskAssignmentEmail,
};

