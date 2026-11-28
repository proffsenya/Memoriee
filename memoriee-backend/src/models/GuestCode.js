const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('./Event');

module.exports = sequelize.define('GuestCode', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  eventId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: { model: Event, key: 'id' },
    onDelete: 'CASCADE',
  },
  number: { type: DataTypes.INTEGER, allowNull: false },
  code: { type: DataTypes.STRING(6), allowNull: false },
  usedPhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  extraPhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  usedExtraPhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  usedReservePhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  revoked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, {
  indexes: [{ unique: true, fields: ['eventId', 'code'] }],
});
