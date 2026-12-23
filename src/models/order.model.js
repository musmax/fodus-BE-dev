const sequelizePaginate = require('sequelize-paginate');
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Order = sequelize.define('order', {
  amount: {
    type: DataTypes.DOUBLE,
  },
  fulfilmentMethod: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'delivery',
  },
  deliveryFee: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  deliveryAddress: {
    type: DataTypes.STRING,
  },
  reference: {
    type: DataTypes.STRING,
  },
  isDelivered: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  orderStatus: {
    type: DataTypes.STRING,
    defaultValue: 'pending',
  },
  deliveryNoteTracker: {
    type: DataTypes.STRING,
  },
  firstName: {
    type: DataTypes.STRING,
  },
  lastName: {
    type: DataTypes.STRING,
  },
  email: {
    type: DataTypes.STRING,
  },
  phoneNumber: {
    type: DataTypes.STRING,
  },
  postCode: {
    type: DataTypes.STRING,
  },
  townOrCity: {
    type: DataTypes.STRING,
  },
  state: {
    type: DataTypes.STRING,
  },
  country: {
    type: DataTypes.STRING,
  },
  order_notes: {
    type: DataTypes.TEXT,
  },
  payment_intent_id: {
    type: DataTypes.STRING,
  },
  inventoryAdjusted: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
});

sequelizePaginate.paginate(Order);

module.exports = { Order };
