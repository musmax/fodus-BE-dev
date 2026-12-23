const sequelizePaginate = require('sequelize-paginate');
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const OrderProducts = sequelize.define('orderProducts', {
  quantity: {
    type: DataTypes.INTEGER,
  },
  variation: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  unitPrice: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
});

sequelizePaginate.paginate(OrderProducts);

module.exports = { OrderProducts };
