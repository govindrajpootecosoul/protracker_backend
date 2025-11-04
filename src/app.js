require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const { connectDatabase } = require('./config/database');

const authRoutes = require('./routes/auth');
const brandRoutes = require('./routes/brands');
const companyRoutes = require('./routes/companies');
const departmentRoutes = require('./routes/departments');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const dashboardRoutes = require('./routes/dashboard');
const searchRoutes = require('./routes/search');
const exportRoutes = require('./routes/export');
const uploadRoutes = require('./routes/upload');
const { logActivity } = require('./middleware/activityLogger');

const app = express();
const os = require('os');

// Security & middleware
app.use(helmet());
app.use(
  cors({
    // Reflect request origin so credentials work across LAN/dev machines
    origin: (origin, callback) => {
      callback(null, true);
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static files from uploads directory
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

const isDev = process.env.NODE_ENV !== 'production';
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isDev ? 10000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: isDev,
});

const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isDev ? 2000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests from this IP, please try again later.',
});

app.use('/api/', apiLimiter);

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ success: true, message: 'OK' });
});

// Routes (with activity logging on protected routes)
app.use('/api/auth', authRoutes);
app.use('/api/brands', logActivity, brandRoutes);
app.use('/api/companies', logActivity, companyRoutes);
app.use('/api/departments', logActivity, departmentRoutes);
app.use('/api/projects', logActivity, projectRoutes);
app.use('/api/tasks', logActivity, taskRoutes);
app.use('/api/dashboard', logActivity, dashboardRoutes);
app.use('/api/search', strictLimiter, logActivity, searchRoutes);
app.use('/api/export', strictLimiter, logActivity, exportRoutes);
app.use('/api/upload', strictLimiter, logActivity, uploadRoutes);

// 404 handler
app.use((req, res, next) => {
  res.status(404).json({ success: false, message: 'Not Found' });
});

// Error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  const message = err.message || 'Internal Server Error';
  res.status(status).json({ success: false, message });
});

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';

function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

async function start() {
  try {
    await connectDatabase();
    app.listen(PORT, HOST, () => {
      const ip = getLocalIp();
      // eslint-disable-next-line no-console
      console.log(`🚀 Server running on http://localhost:${PORT}`);
      // eslint-disable-next-line no-console
      console.log(`🌐 Network:           http://${ip}:${PORT}`);
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  start();
}

module.exports = app;


