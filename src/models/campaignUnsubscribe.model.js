const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const CampaignUnsubscribe = sequelize.define(
  'campaign_unsubscribe',
  {
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
  },
  {
    tableName: 'campaign_unsubscribes',
  }
);

module.exports = { CampaignUnsubscribe };
