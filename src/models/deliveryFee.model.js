const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const DeliveryFee = sequelize.define(
  'delivery_fee',
  {
    minWeight: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    maxWeight: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    fee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
  },
  {
    tableName: 'delivery_fees',
  }
);

module.exports = { DeliveryFee };
