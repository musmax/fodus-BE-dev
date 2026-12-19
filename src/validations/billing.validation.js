const Joi = require('joi');

const createOrder = {
  body: Joi.object().keys({
    paymentMethod: Joi.string().valid('stripe').required(),
    deliveryAddress: Joi.string().required(),
    deliveryFee: Joi.number().min(0),
    currentUser: Joi.object().keys({
      firstName: Joi.string().required(),
      lastName: Joi.string().required(),
      email: Joi.string().email().required(),
      phoneNumber: Joi.string().required(),
      cityTown: Joi.string().required(),
      postCode: Joi.string().required(),
      state: Joi.string(),
      country: Joi.string(),
      order_notes: Joi.string(),
    }),
    paymentObjects: Joi.array()
      .items(
        Joi.object().keys({
          productId: Joi.number().integer().required(),
          quantity: Joi.number().integer().min(1).max(50).required(),
          variation: Joi.string().allow('', null),
        })
      )
      .min(1)
      .required(),
  }),
};


const getOrders = {
  query: Joi.object().keys({
    transactionId: Joi.number(),
    deliveryAddress: Joi.string(),
    isDelivered: Joi.boolean(),
    firstName: Joi.string(),
    lastName: Joi.string(),
    email: Joi.string(),
    phoneNumber: Joi.string(),
    cityTown: Joi.string(),
    postCode: Joi.string(),
    state: Joi.string(),
    page: Joi.number().integer().min(1),
    paginate: Joi.number().integer().min(1),
  }),
};

const getTransactions = {
  query: Joi.object().keys({
    orderId: Joi.number(),
    status: Joi.string(),
    reference: Joi.string(),
    paymentMethod: Joi.string().valid('paystack', 'flutterwave', 'monify', 'wallet', 'offline'),
    alertType: Joi.string().valid('credit', 'debit', 'reverse', 'overdraft'),
  }),
};

const verifyTransaction = {
  query: Joi.object().keys({
    payment_intent_id: Joi.string().trim().required(),
  }),
};

const getOrderById = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
};

const trackOrder = {
  query: Joi.object().keys({
    reference: Joi.string().trim().required(),
    email: Joi.string().trim().email().required(),
  }),
};

const getTransactionById = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
};

const updateOrderTracker = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
  body: Joi.object().keys({
    deliveryNote: Joi.string(),
    isDelivered: Joi.string(),
  }),
};

const updateOrderStatus = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
  body: Joi.object().keys({
    orderStatus: Joi.string().valid('pending', 'preparing', 'out_for_delivery', 'delivered').required(),
  }),
};



module.exports = {
  createOrder,
  getOrderById,
  getOrders,
  trackOrder,
  verifyTransaction,
  getTransactionById,
  updateOrderTracker,
  updateOrderStatus,
  getTransactions
};
