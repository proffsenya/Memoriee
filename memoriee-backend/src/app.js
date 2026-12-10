const express = require('express');
const cors = require('cors');
const { Transaction } = require('sequelize');
require('dotenv').config();

const sequelize = require('./config/database');
const authRoutes = require('./routes/authRoutes');
const eventRoutes = require('./routes/eventRoutes');
const photoRoutes = require('./routes/photoRoutes');
const guestRoutes = require('./routes/guestRoutes');
const filterRoutes = require('./routes/filterRoutes');
const { reconcileEventPhotoLimits } = require('./services/photoQuota');

const app = express();


// HTTPS redirect for production
if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    if (req.header('x-forwarded-proto') !== 'https') {
      res.redirect(`https://${req.header('host')}${req.url}`);
    } else {
      next();
    }
  });
}

// CORS configuration
const allowedOrigins = process.env.CORS_ORIGIN 
  ? process.env.CORS_ORIGIN.split(',')
  : ['http://localhost:3000', 'http://localhost:5173'];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/photos', photoRoutes);
app.use('/api/guest', guestRoutes);
app.use('/api/filters', filterRoutes);

const syncDatabase = async () => {
  try {
    await sequelize.sync();
    const schema = sequelize.getQueryInterface();
    // Rebuilding SQLite tables can turn composite unique indexes into per-column constraints.
    await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      for (const model of Object.values(sequelize.models)) {
        const table = model.getTableName();
        const columns = await schema.describeTable(table, { transaction });
        for (const attribute of Object.values(model.getAttributes())) {
          if (!Object.hasOwn(columns, attribute.field)) {
            await schema.addColumn(table, attribute.field, attribute, { transaction });
          }
        }
      }
    });
    await reconcileEventPhotoLimits();
    
    console.log('Database synced successfully');
  } catch (err) {
    console.error('DB error:', err);
    throw err;
  }
};

app.locals.databaseReady = syncDatabase();

module.exports = app;
