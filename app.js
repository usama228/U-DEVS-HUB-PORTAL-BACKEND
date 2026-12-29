const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const env = require('./config/env');
const sequelize = require('./config/db');
require('./models/associations');
const userRoutes = require('./routes/userRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(helmet());
app.use(cors({
  origin: '*', // tighten to your frontend URL later
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());

// Only non-sensitive files go here. CNIC images must NEVER be stored in public/.
app.use('/public', express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => res.send('Welcome to the API!'));

app.use('/api/users', userRoutes);
// More routes will be mounted here (auth, courses, ...)

// Error format from the spec: { success:false, code, message, errors:[] }
app.use((req, res) => {
  res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Route not found', errors: [] });
});
app.use(errorHandler);

(async () => {
  try {
    await sequelize.authenticate();
    await sequelize.sync(); // creates missing tables only
    app.listen(env.port, () => console.log(`Server running on http://localhost:${env.port}`));
  } catch (err) {
    console.error('Could not start:', err.message);
    process.exit(1);
  }
})();
