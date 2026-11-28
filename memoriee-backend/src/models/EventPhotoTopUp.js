const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('./Event');

module.exports = sequelize.define('EventPhotoTopUp', {
  eventId: {
    type: DataTypes.UUID,
    primaryKey: true,
    references: { model: Event, key: 'id' },
    onDelete: 'CASCADE',
  },
  requestId: { type: DataTypes.UUID, primaryKey: true },
  codeId: { type: DataTypes.UUID, allowNull: true },
  amount: { type: DataTypes.INTEGER, allowNull: false },
  enteredAsTotal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  kind: { type: DataTypes.STRING, allowNull: false, defaultValue: 'purchase' },
  recipients: { type: DataTypes.INTEGER, allowNull: true },
});
