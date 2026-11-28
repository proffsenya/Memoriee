const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const User = require('./User');

const Event = sequelize.define('Event', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  date: { type: DataTypes.DATEONLY, allowNull: false },
  category: { type: DataTypes.STRING, allowNull: false },
  filter: { type: DataTypes.ENUM('warm', 'bw', 'vintage'), defaultValue: 'warm' },
  filterId: { type: DataTypes.STRING, defaultValue: 'warm' },
  filterParams: {
    type: DataTypes.JSON,
    defaultValue: {
      filterType: 'warm',
      brightness: 1.0,
      contrast: 1.05,
      saturation: 1.1,
      hue: 0,
      warmth: 15,
      tint: 5,
      fade: 0,
      vignette: 0
    }
  },
  filters: {
    type: DataTypes.JSON,
    defaultValue: null
  },
  plan: {
    type: DataTypes.STRING,
    defaultValue: null
  },
  extraPhotos: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  photosPerGuest: { type: DataTypes.INTEGER, defaultValue: 30 },
  guestCodesRequired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  guestCount: { type: DataTypes.INTEGER, allowNull: false },
  totalPhotos: { type: DataTypes.INTEGER, allowNull: false },
  usedPhotos: { type: DataTypes.INTEGER, defaultValue: 0 },
  personalPhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  usedPersonalPhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  reservePhotos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  photoLimitsReconciled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  userId: { type: DataTypes.UUID, references: { model: User, key: 'id' } },
}, { timestamps: true });

User.hasMany(Event, { foreignKey: 'userId' });
Event.belongsTo(User, { foreignKey: 'userId' });

module.exports = Event;
