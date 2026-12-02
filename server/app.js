import express from 'express';
import { rateLimit } from 'express-rate-limit';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Route imports
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import opportunityRoutes from './routes/opportunityRoutes.js';
import assistanceRequestRoutes from './routes/assistanceRequestRoutes.js';
import applicationRoutes from './routes/applicationRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import communityRoutes from './routes/communityRoutes.js';
import organizationRoutes from './routes/organizationRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import resourceRoutes from './routes/resourceRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { workspaceRouter, invitationRouter, workspaceError } from './workspace/routes.js';
import { githubCallbackRouter } from './workspace/services.js';

dotenv.config();

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

// Enable CORS and JSON parsing
const allowedOrigins = (
  process.env.FRONTEND_URL ||
  process.env.CLIENT_URL ||
  'http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (health checks, curl) and configured site origins.
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, '')))
        return callback(null, true);
      return callback(new Error('Origin is not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging in development
app.use((req, res, next) => {
  if (process.env.NODE_ENV === 'development' && req.method !== 'OPTIONS') {
    console.log(`[${new Date().toISOString().substring(11, 19)}] ${req.method} ${req.originalUrl}`);
  }
  next();
});

app.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) =>
    json(
      JSON.parse(
        JSON.stringify(body, (key, value) =>
          ['password', 'resetPasswordToken', 'resetPasswordExpires'].includes(key)
            ? undefined
            : value,
        ),
      ),
    );
  next();
});

// Mount API routes
app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) =>
      res
        .status(429)
        .json({
          success: false,
          message: 'Too many authentication attempts. Please try again later.',
        }),
  }),
  authRoutes,
);
app.use('/api/users', userRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/assistance-requests', assistanceRequestRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/workspace/github', githubCallbackRouter, workspaceError);
app.use('/api/projects/invitations', invitationRouter);
app.use('/api/projects/:projectId/workspace', workspaceRouter);
app.use('/api/projects', projectRoutes);
app.use('/api/communities', communityRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/resources', resourceRoutes);
app.use('/api/admin', adminRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    app: 'LinkUp API',
    tagline: 'Discover Opportunities. Connect with People. Create an Impact.',
    time: new Date().toISOString(),
  });
});

// Serve production static frontend if built
const clientDistPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.use('/api', (req, res) =>
  res.status(404).json({ success: false, message: 'API route not found.' }),
);

// Centralized error handler
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

export default app;
