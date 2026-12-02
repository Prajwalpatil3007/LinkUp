import { createServer } from 'node:http';
import { attachWorkspaceRealtime } from './workspace/events.js';
import { startWorkspaceReminders } from './workspace/reminders.js';
import 'dotenv/config';
import app from './app.js';
import { connectDB } from './config/db.js';
import { seedDatabaseIfEmpty } from './seed/seedData.js';
const PORT = process.env.PORT || 5000;

// Start server and initialize database & sample seed data
const startServer = async () => {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required in production');
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters in production');
    }
  }
  await connectDB();
  if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_DATA === 'true') {
    await seedDatabaseIfEmpty();
  }

  const server = createServer(app);
  attachWorkspaceRealtime(server);
  startWorkspaceReminders();
  server.listen(PORT, () => {
    console.log(`🚀 LinkUp Backend Server running smoothly on http://localhost:${PORT}`);
  });
};

startServer().catch((error) => {
  console.error('Server startup failed:', error.message);
  process.exitCode = 1;
});
