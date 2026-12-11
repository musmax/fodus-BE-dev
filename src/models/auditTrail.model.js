const { DataTypes } = require('sequelize');
const sequelizePaginate = require('sequelize-paginate');
const { sequelize } = require('../config/database');

const AuditTrail = sequelize.define('audit_trail', {
  actor: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'anonymous user',
  },
  action: {
    type: DataTypes.STRING,
    },
  module: {
    type: DataTypes.STRING,
    },
  browser: {
    type: DataTypes.STRING,
    },
  route: {
    type: DataTypes.STRING,
    },
  ip: {
    type: DataTypes.STRING,
    },
  status: {
    type: DataTypes.STRING,
    },
});

sequelizePaginate.paginate(AuditTrail);

module.exports = { AuditTrail };
