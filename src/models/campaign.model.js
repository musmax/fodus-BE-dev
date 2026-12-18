const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Campaign = sequelize.define(
  'campaign',
  {
    subject: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    body: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    banner_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    audience: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'all',
    },
    recipient_emails: {
      type: DataTypes.JSON,
      allowNull: false,
    },
    sent_emails: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
    },
    recipient_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    sent_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    failed_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'sending',
    },
  },
  {
    tableName: 'campaigns',
  }
);

module.exports = { Campaign };
