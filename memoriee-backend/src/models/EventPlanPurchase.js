const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const User = require('./User');

module.exports = sequelize.define('EventPlanPurchase', {
  userId: {
    type: DataTypes.UUID,
    primaryKey: true,
    references: { model: User, key: 'id' },
    onDelete: 'CASCADE',
  },
  requestId: { type: DataTypes.UUID, primaryKey: true },
  fingerprint: { type: DataTypes.STRING(64), allowNull: false },
  eventIds: { type: DataTypes.JSON, allowNull: false },
});
