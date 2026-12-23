const { Op, Sequelize } = require('sequelize');
const httpStatus = require('http-status');
const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const { buildWhereCondition } = require('../utils/FilterSort');
const { Order } = require('../models/order.model');
const { OrderProducts } = require('../models/order_products.model');
const { Transaction } = require('../models/transaction.model');
const { initializePaystackTransaction, verifyPayment } = require('./paystack.service');
const { initializeStripeTransaction, verifyStripePayment, handleStripeWebhook, refundStripePayment } = require('./stripe');
const { adjustInventoryForOrder, variationWeightKg, availableQuantity } = require('./product.service');
const { sequelize } = require('../config/database');
const { DeliveryFee } = require('../models/deliveryFee.model');
const { Wallet } = require('../models/wallet.model');
const {
  sendConfirmationEmail,
  sendOrderConfirmationEmail,
  sendOrderNotificationToOwner,
  sendOrderOutForDeliveryEmail,
  sendOrderDeliveredThankYouEmail,
} = require('./email.service');
const logger = require('../config/logger');
const emailQueue = require('./emailQueue.service');
const { Product } = require('../models/product.model');
const {
  PICKUP_AREA,
  PICKUP_FEE_NOTE,
  isPickupOrder,
  getLineUnitPrice,
  getLineName,
  getOrderDeliveryFee,
} = require('../utils/orderDetails');

/**
 * @typedef {Object} PaymentObject
 * @property {string} paymentMethod - The payment method (e.g., 'paystack', 'flutterwave', 'wallet').
 * @property {Array.<{productId: number, quantity: number}>} paymentObjects - An array of objects, each containing a productId and quantity.
 */

/**
 * Helper function find wallet
 */
const findWallet = async (userId) => {
  const wallet = await Wallet.findOne({ where: { userId } });
  if (!wallet) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Wallet not found');
  }
  return wallet;
}

const FALLBACK_DELIVERY_RATES = [
  { minWeight: 0, maxWeight: 1.99, fee: 5.5 },
  { minWeight: 2.01, maxWeight: 19.9, fee: 9.5 },
];

const feeForWeight = (weightKg, rates) => {
  const bands = (rates.length > 0 ? rates : FALLBACK_DELIVERY_RATES)
    .map((rate) => ({
      minWeight: Number(rate.minWeight),
      maxWeight: Number(rate.maxWeight),
      fee: Number(rate.fee),
    }))
    .filter((rate) => Number.isFinite(rate.minWeight) && Number.isFinite(rate.maxWeight) && Number.isFinite(rate.fee))
    .sort((a, b) => a.minWeight - b.minWeight);

  const match = bands.find((band) => weightKg >= band.minWeight && weightKg <= band.maxWeight);
  if (match) return match.fee;
  const next = bands.find((band) => weightKg < band.minWeight);
  if (next) return next.fee;
  return bands.length ? bands[bands.length - 1].fee : 0;
};

const resolveOrderLine = (product, item) => {
  const quantity = Number(item.quantity);
  const requested = String(item.variation || '').trim();
  const variations = Array.isArray(product.product_variation_prices) ? product.product_variation_prices : [];
  const sizes = Array.isArray(product.availableSizes) ? product.availableSizes.map((size) => String(size).trim()) : [];

  if (!requested) {
    return {
      product,
      quantity,
      variation: null,
      unitPrice: Number(product.price),
      weight: Number(product.weight) || 0,
    };
  }

  const matchedVariation = variations.find(
    (variation) => String(variation.variety_name || '').trim().toLowerCase() === requested.toLowerCase()
  );
  if (matchedVariation) {
    const unitPrice = Number(matchedVariation.price);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${product.name} has an invalid option price`);
    }
    const weight = variationWeightKg(matchedVariation);
    if (!weight) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${product.name} ${matchedVariation.variety_name} has no weight for delivery`);
    }
    return {
      product,
      quantity,
      variation: matchedVariation.variety_name,
      unitPrice,
      weight,
    };
  }

  const matchedSize = sizes.find((size) => size.toLowerCase() === requested.toLowerCase());
  if (matchedSize || variations.length === 0) {
    return {
      product,
      quantity,
      variation: requested,
      unitPrice: Number(product.price),
      weight: Number(product.weight) || 0,
    };
  }

  throw new ApiError(httpStatus.BAD_REQUEST, `${product.name} does not have that option`);
};

const calculateDeliveryFee = async (lines) => {
  const rates = await DeliveryFee.findAll({ order: [['minWeight', 'ASC']] });
  const sectionWeights = new Map();

  lines.forEach((line) => {
    const section = line.product.section || 'edibles';
    const current = sectionWeights.get(section) || 0;
    sectionWeights.set(section, current + line.weight * line.quantity);
  });

  let deliveryFee = 0;
  sectionWeights.forEach((totalWeight, section) => {
    if (section === 'buka') return;
    if (section === 'fashion' || section === 'edibles') {
      deliveryFee += feeForWeight(totalWeight, rates);
    }
  });

  return Number(deliveryFee.toFixed(2));
};

/**
 * Create a new transaction
 * @param {Object} transactionBody
 * @param {number} currentUser
 * @returns {Promise<PaymentObject>}
 */
const initializeOrderTransaction = async (transactionBody) => {
  const { paymentMethod, paymentObjects, deliveryAddress, currentUser } = transactionBody;
  const fulfilmentMethod = transactionBody.fulfilmentMethod === 'pickup' ? 'pickup' : 'delivery';
  const isPickup = fulfilmentMethod === 'pickup';
  if (paymentMethod !== 'stripe') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Orders must be paid online');
  }
  if (!Array.isArray(paymentObjects) || paymentObjects.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment objects must be a non-empty array');
  }

  const lines = [];
  for (const item of paymentObjects) {
    const product = await Product.findByPk(item.productId);

    if (!product || product.hasBeenDeleted) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Product with ID ${item.productId} not found`);
    }

    if (product.isOutOfStock) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${product.name} is currently unavailable`);
    }

    const line = resolveOrderLine(product, item);
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${product.name} has an invalid price`);
    }
    const stock = availableQuantity(product, line.variation);
    if (!Number.isFinite(stock) || stock < line.quantity) {
      const label = line.variation ? `${product.name} ${line.variation}` : product.name;
      throw new ApiError(httpStatus.BAD_REQUEST, `${label} does not have enough stock`);
    }
    lines.push(line);
  }

  const orderReference = crypto.randomBytes(5).toString('hex');
  const productTotalAmount = Number(
    lines.reduce((total, line) => total + line.unitPrice * line.quantity, 0).toFixed(2)
  );
  const deliveryFee = isPickup ? 0 : await calculateDeliveryFee(lines);
  const orderTotalAmount = Number((productTotalAmount + deliveryFee).toFixed(2));

  if (paymentMethod === 'stripe') {
    const payment = await initializeStripeTransaction(orderTotalAmount, currentUser.email, {
      order_reference: orderReference,
      customer_name: `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim(),
      fulfilment_method: fulfilmentMethod,
      delivery_fee: String(deliveryFee),
      product_total: String(productTotalAmount),
    });
    if (!payment.status) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Unable to initialise the payment');
    }
    const order = await Order.create({
      firstName: currentUser.firstName,
      lastName: currentUser.lastName,
      email: currentUser.email,
      phoneNumber: currentUser.phoneNumber,
      amount: orderTotalAmount,
      reference: orderReference,
      payment_intent_id: payment.data.payment_intent_id,
      fulfilmentMethod,
      deliveryFee,
      deliveryAddress: isPickup ? null : deliveryAddress,
      townOrCity: isPickup ? null : currentUser.cityTown || currentUser.townOrCity,
      postCode: isPickup ? null : currentUser.postCode,
      state: isPickup ? null : currentUser.state,
      country: currentUser.country || 'United Kingdom',
      order_notes: currentUser.order_notes,
    });
    await Promise.all(
      lines.map(async (line) => {
        await OrderProducts.create({
          orderId: order.id,
          productId: line.product.id,
          quantity: line.quantity,
          variation: line.variation,
          unitPrice: line.unitPrice,
        })
      })
    )
    await Transaction.create({
      orderId: order.id,
      paymentMethod: paymentMethod,
      amount: orderTotalAmount,
      status: 'pending',
      reference: payment.data.payment_intent_id,
      userId: currentUser.id,
    })
    return {
      status: payment.data.status,
      payment,
      clientSecret: payment.data.client_secret,
      paymentIntentId: payment.data.payment_intent_id,
      amount: orderTotalAmount,
    };
  }
  else if (paymentMethod === 'paystack') {
    // lets initiate the order
    const order = await Order.create({
      userId: currentUser,
      amount: productTotalAmount,
      deliveryAddress
    });
    // lets associate the products to the order
    await Promise.all(
      paymentObjects.map(async (productObject) => {
        await OrderProducts.create({
          orderId: order.id,
          productId: productObject.productId,
          quantity: productObject.quantity,
          variation: productObject.variation || null
        })
      })
    )
    // lets talk to the gateway
    const amountInKobo = productTotalAmount * 100;
    const payment = await initializePaystackTransaction(amountInKobo, currentUser.email);
    if (!payment.status) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Unable to initialise the payment');
    }
    // lets initiate the transaction
    const transaction = await Transaction.create({
      orderId: order.id,
      paymentMethod: paymentMethod,
      amount: productTotalAmount,
      status: 'pending',
      reference: payment.data.reference,
      userId: currentUser.id,
    })
    await order.update({ transactionId: transaction.id });
    return {
      url: payment.data.authorization_url,
      reference: payment.data.reference
    };
  }
  else if (paymentMethod === 'wallet') {
    // lets get the user wallet detail
    const userWallet = await findWallet(currentUser.id);
    if (userWallet.balance === 0 || userWallet.balance < productTotalAmount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Insufficient balance');
    }
    // lets deduct the amount from the user wallet
    await userWallet.update({ balance: userWallet.balance - productTotalAmount });
    // lets initiate the order
    const order = await Order.create({
      userId: currentUser,
      amount: productTotalAmount,
      deliveryAddress
    });
    // lets initiate the transaction
    const transaction = await Transaction.create({
      orderId: order.id,
      paymentMethod: paymentMethod,
      amount: productTotalAmount,
      status: 'success',
      reference: 'wallet',
      alertType: 'debit',
      userId: currentUser.id,
    })
    await order.update({ transactionId: transaction.id });
    // lets associate the products to the order
    await Promise.all(
      paymentObjects.map(async (productObject) => {
        await OrderProducts.create({
          orderId: order.id,
          productId: productObject.productId,
          quantity: productObject.quantity,
          variation: productObject.variation || null
        })
      })
    )
    await adjustInventoryForOrder(order.id);
    return {
      message: 'wallet payment successful'
    }
  }
  else {
    // offline / bank transfer
    const order = await Order.create({
      firstName: currentUser.firstName,
      lastName: currentUser.lastName,
      email: currentUser.email,
      phoneNumber: currentUser.phoneNumber,
      townOrCity: currentUser.cityTown || currentUser.townOrCity,
      postCode: currentUser.postCode,
      state: currentUser.state,
      country: currentUser.country || 'United Kingdom',
      amount: orderTotalAmount,
      reference: orderReference,
      deliveryAddress,
      order_notes: currentUser.order_notes,
    });
    await Promise.all(
      paymentObjects.map(async (productObject) => {
        await OrderProducts.create({
          orderId: order.id,
          productId: productObject.productId,
          quantity: productObject.quantity,
          variation: productObject.variation || null
        })
      })
    )
    await Transaction.create({
      orderId: order.id,
      paymentMethod: paymentMethod,
      amount: orderTotalAmount,
      status: 'offline-payment',
    })
    // await order.update({ transactionId: transaction.id });

    // For offline payments, send confirmation email immediately
    // Fetch the complete order with products for the email
    const completeOrder = await Order.findOne({
      where: { id: order.id },
      include: [
        {
          association: 'order_transaction',
          include: [
            {
              association: 'user_transaction',
              attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
            }
          ]
        },
        {
          association: 'order_product',
          include: [
            {
              association: 'product_order',
            }
          ]
        }
      ]
    });

    // Queue email jobs for background processing
    emailQueue.add({
      type: 'order_confirmation',
      data: completeOrder
    });

    emailQueue.add({
      type: 'owner_notification',
      data: completeOrder
    });

    await adjustInventoryForOrder(order.id);

    return {
      message: 'kindly make a direct payment to fodus bank account',
    };
  }

}

const loadOrderForPayment = async (paymentIntentId) => {
  const order = await Order.findOne({
    where: { payment_intent_id: paymentIntentId },
    include: [
      {
        association: 'order_transaction',
      },
      {
        association: 'order_product',
        include: [
          {
            association: 'product_order',
          },
        ],
      },
    ],
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Order not found');
  }
  return order;
};

const confirmPaidStripeOrder = async (paymentIntentId) => {
  if (!paymentIntentId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment reference is required');
  }

  const verifyTransaction = await verifyStripePayment(paymentIntentId);
  if (verifyTransaction.data.status !== 'succeeded' || verifyTransaction.data.currency !== 'gbp') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment not completed');
  }

  let confirmedNow = false;
  let orderSummary;

  await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({
      where: { payment_intent_id: paymentIntentId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!order) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Order not found');
    }

    const paymentRecord = await Transaction.findOne({
      where: { orderId: order.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    orderSummary = {
      id: order.id,
      reference: order.reference,
      amount: order.amount,
    };

    if (paymentRecord && paymentRecord.status === 'success') {
      return;
    }

    if (paymentRecord) {
      await paymentRecord.update({ status: 'success' }, { transaction });
    }
    confirmedNow = true;
  });

  if (confirmedNow) {
    const order = await loadOrderForPayment(paymentIntentId);
    emailQueue.add({
      type: 'order_confirmation',
      data: order,
    });
    emailQueue.add({
      type: 'owner_notification',
      data: order,
    });
    await adjustInventoryForOrder(order.id);
  }

  return {
    status: true,
    message: 'Payment verified successfully',
    order: orderSummary,
  };
};

const verifyStripeOrderTransaction = async (paymentIntentId) => confirmPaidStripeOrder(paymentIntentId);

const handleStripePaymentEvent = async (event) => {
  if (!event || event.type !== 'payment_intent.succeeded') {
    return { received: true };
  }

  const paymentIntentId = event.data && event.data.object && event.data.object.id;
  try {
    await confirmPaidStripeOrder(paymentIntentId);
  } catch (error) {
    if (error.statusCode === httpStatus.NOT_FOUND) {
      logger.warn('Stripe payment succeeded for an unknown order');
      return { received: true };
    }
    throw error;
  }
  return { received: true };
};

/**
 * Create a new transaction
 * @param {Object} transactionBody
 * @param {number} currentUser
 * @returns {Promise<PaymentObject>}
 */
const initializeWalletTransaction = async (transactionBody, currentUser) => {
  const { amount } = transactionBody;
  const amountInKobo = amount * 100;
  const payment = await initializePaystackTransaction(amountInKobo, currentUser.email);
  if (!payment.status) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unable to initialise the payment');
  }
  // lets initiate the transaction
  await Transaction.create({
    paymentMethod: 'wallet',
    amount: productTotalAmount,
    status: 'success',
    reference: payment.data.reference,
    userId: currentUser.id,
    alertType: 'credit'
  })
  return {
    url: payment.data.authorization_url,
    reference: payment.data.reference
  };

}

/**
 * Transfer from wallet
 */
const transferFromWallet = async (transferBody, currentUser) => {
  const userWallet = await findWallet(currentUser.id);
  if (receiverId === currentUser.id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'You cannot transfer to yourself');
  }
  const { amount, receiverId } = transferBody;
  if (userWallet < 0 || userWallet == 0 || userWallet.balance < amount) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Insufficient balance');
  }
  const receiverWallet = await findWallet(receiverId);
  const newBalance = userWallet.balance - amount;

  const senderWalletBalance = userWallet.update({ balance: newBalance - amount });
  // lets save the transaction
  await Transaction.create({
    paymentMethod: 'wallet',
    amount,
    status: 'success',
    userId: currentUser.id,
    alertType: 'debit'
  })
  const receiverWalletBalance = receiverWallet.update({ balance: receiverWallet.balance + amount });
  // lets save the transaction
  await Transaction.create({
    paymentMethod: 'wallet',
    amount,
    status: 'success',
    userId: receiverId,
    alertType: 'credit'
  })
}

/**
 * Verify the transaction
 * @param {Object} transactionBody
 * @param {number} currentUser
 * @returns {Promise<PaymentObject>}
 */
const verifyTransaction = async (reference, currentUser) => {
  // lets verify the transaction
  const verifyPaymentRef = await verifyPayment(reference);
  // console.log(reference);
  if (!verifyPaymentRef.status) {
    throw new ApiError(httpStatus.BAD_GATEWAY, 'Unable to verify the transaction');
  }
  // find the transaction with the reference
  const transaction = await Transaction.findOne({ where: { reference } });
  if (!transaction) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Transaction not found');
  }
  if (transaction.paymentMethod === 'paystack') {
    // lets update the transaction status
    await transaction.update({ status: 'success' });
    // lets attach the reference to the order
    const order = await fetchOrderById(transaction.orderId);
    await order.update({ reference });
    await adjustInventoryForOrder(order.id);
    return {
      message: 'Payment verify successful',
    }
  }
  // lets update the transaction status
  await transaction.update({ status: 'success' });
  // lets credit the user with amount now
  const userWallet = await findWallet(currentUser.id);
  userWallet.update({ balance: transaction.amount + userWallet.balance });
  return {
    message: 'Wallet Payment verify successful',
  }
}


/**
 * Fetch all Order
 * @param {Object} filter
 * @param {string} filter.transactionId
 * @param {string} filter.status
 * @returns {Promise<*>}
 */
const fetchAllOrders = async (filter, options) => {
  const { docs, pages, total } = await Order.paginate({
    where: buildWhereCondition({ ...filter }),
    order: [['createdAt', 'DESC']],
    ...options,
    include: [
      {
        association: 'order_transaction',
        include: [
          {
            association: 'user_transaction',
            attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
          }
        ]
      },
      {
        association: 'order_product',
        include: [
          {
            association: 'product_order',
          }
        ]
      }
    ]
  });
  return {
    orders: docs,
    pagination: {
      limit: options.paginate,
      page: options.page,
      totalResults: total,
      totalPages: pages,
    },
  };
};

/**
 * Fetch all Order
 * @param {Object} filter
 * @param {string} filter.transactionId
 * @param {string} filter.status
 * @param {string} filter.isWalletTransaction
 * @param {string} filter.alertType
 * @returns {Promise<*>}
 */
const fetchTransactions = async (filter, options) => {
  const { docs, pages, total } = await Transaction.paginate({
    where: buildWhereCondition({ ...filter }),
    ...options,
    order: [['createdAt', 'DESC']],
    include: [
      {
        association: 'user_transaction',
        attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
      }
    ]
  });
  return {
    transactions: docs,
    pagination: {
      limit: options.paginate,
      page: options.page,
      totalResults: total,
      totalPages: pages,
    },
  };
};

/**
 * Fetch a Order by id
 * @param {number} id
 * @returns {Promise<ProductObject>}
 */
const fetchOrderById = async (id) => {
  const order = await Order.findByPk(id, {
    include: [
      {
        association: 'order_transaction',
        include: [
          {
            association: 'user_transaction',
            attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
          }
        ]
      },
      {
        association: 'order_product',
        include: [
          {
            association: 'product_order',
          }
        ]
      }
    ]
  });
  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Order not found');
  }
  return order;
};

const ORDER_STATUS_LABELS = {
  pending: 'New order',
  preparing: 'Preparing',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
};

const PICKUP_STATUS_LABELS = {
  ...ORDER_STATUS_LABELS,
  out_for_delivery: 'Ready for pickup',
  delivered: 'Completed',
};

const resolvePublicOrderStatus = (order) => {
  const labels = isPickupOrder(order) ? PICKUP_STATUS_LABELS : ORDER_STATUS_LABELS;
  const orderStatus = order.orderStatus || (order.isDelivered ? 'delivered' : 'pending');
  if (labels[orderStatus]) {
    return { key: orderStatus, label: labels[orderStatus] };
  }
  const key = order.isDelivered ? 'delivered' : 'pending';
  return { key, label: labels[key] };
};

/**
 * Public order tracking by reference (or order id)
 * @param {string} reference
 * @returns {Promise<Object>}
 */
const trackOrderByReference = async (reference, email) => {
  const cleaned = String(reference || '').trim();
  const cleanedEmail = String(email || '').trim().toLowerCase();
  if (!cleaned || !cleanedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Order reference and email are required');
  }

  const include = [
    {
      association: 'order_transaction',
      attributes: ['id', 'status', 'paymentMethod', 'amount', 'reference'],
    },
    {
      association: 'order_product',
      include: [
        {
          association: 'product_order',
          attributes: ['id', 'name', 'price', 'productImage', 'product_variation_prices'],
        },
      ],
    },
  ];

  const order = await Order.findOne({
    where: { reference: cleaned },
    include,
  });

  if (!order || String(order.email || '').trim().toLowerCase() !== cleanedEmail) {
    throw new ApiError(httpStatus.NOT_FOUND, 'No order found for that reference and email');
  }

  const status = resolvePublicOrderStatus(order);
  const products = (order.order_product || []).map((item) => ({
    name: getLineName(item),
    quantity: item.quantity,
    price: getLineUnitPrice(item),
    image: item.product_order?.productImage || null,
  }));

  return {
    id: order.id,
    reference: order.reference,
    status: status.key,
    statusLabel: status.label,
    amount: Number(order.amount || 0),
    fulfilmentMethod: isPickupOrder(order) ? 'pickup' : 'delivery',
    pickupArea: isPickupOrder(order) ? PICKUP_AREA : null,
    pickupNote: isPickupOrder(order) ? PICKUP_FEE_NOTE : null,
    deliveryFee: getOrderDeliveryFee(order, order.order_product),
    createdAt: order.createdAt,
    firstName: order.firstName,
    lastName: order.lastName,
    email: order.email,
    phoneNumber: order.phoneNumber,
    deliveryAddress: order.deliveryAddress,
    townOrCity: order.townOrCity,
    state: order.state,
    postCode: order.postCode,
    country: order.country || 'United Kingdom',
    deliveryNote: order.deliveryNoteTracker || null,
    isDelivered: Boolean(order.isDelivered),
    paymentMethod: order.order_transaction?.paymentMethod || null,
    paymentStatus: order.order_transaction?.status || null,
    products,
  };
};

/**
 * Fetch a Order by id
 * @param {number} id
 * @returns {Promise<ProductObject>}
 */
const fetchTransactionById = async (id) => {
  const transaction = await Transaction.findByPk(id, {
    include: [
      {
        association: 'user_transaction',
        attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
      }
    ]
  });
  if (!transaction) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Transaction not found');
  }
  return transaction;
};

/**
 * Fetch a wallet by id
 * @param {number} id
 * @returns {Promise<ProductObject>}
 */
const fetchWalletById = async (id) => {
  const wallet = await Wallet.findByPk(id, {
    include: [
      {
        association: 'user_wallet',
        attributes: ['id', 'firstName', 'lastName', 'email', 'profileImage'],
      },
      {
        association: 'user_transactions',
      },

    ]
  });
  if (!wallet) {
    throw new ApiError(httpStatus.NOT_FOUND, 'wallet not found');
  }
  return wallet;
};


/**
 * Update tracker
 * @param {number} id
 * @param {Object} updateBody
 * @param {string} updateBody.deliveryNoteTracker
 * @param {boolean} updateBody.isDelivered
 * @returns {Promise<*>}
 */
const updateOrderTracker = async (id, updateBody) => {
  const order = await fetchOrderById(id);
  Object.assign(order, updateBody);
  await order.save();
  return order;
};

const canMoveOrderStatus = (from, to) => {
  if (from === to) return true;
  if (from === 'delivered') return false;
  if (from === 'out_for_delivery') return to === 'delivered';
  return true;
};

const updateOrderStatus = async (id, orderStatus) => {
  const allowed = ['pending', 'preparing', 'out_for_delivery', 'delivered'];
  if (!allowed.includes(orderStatus)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid order status');
  }
  const order = await fetchOrderById(id);
  const previousStatus = order.orderStatus || (order.isDelivered ? 'delivered' : 'pending');
  if (!canMoveOrderStatus(previousStatus, orderStatus)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      previousStatus === 'delivered'
        ? 'This order is already finished and the status cannot be changed'
        : isPickupOrder(order)
          ? 'Ready for pickup cannot be reversed. You can only mark this order as completed'
          : 'Out for delivery cannot be reversed. You can only mark this order as delivered'
    );
  }
  await order.update({
    orderStatus,
    isDelivered: orderStatus === 'delivered',
  });
  const updatedOrder = await fetchOrderById(id);

  if (previousStatus !== 'out_for_delivery' && orderStatus === 'out_for_delivery') {
    try {
      await sendOrderOutForDeliveryEmail(updatedOrder);
    } catch (error) {
      logger.error(`Failed to send out for delivery email for order #${id}:`, error);
    }
  }

  if (previousStatus !== 'delivered' && orderStatus === 'delivered') {
    try {
      await sendOrderDeliveredThankYouEmail(updatedOrder);
    } catch (error) {
      logger.error(`Failed to send delivered thank-you email for order #${id}:`, error);
    }
  }

  return updatedOrder;
};


module.exports = {
  verifyTransaction,
  fetchTransactions,
  fetchAllOrders,
  fetchOrderById,
  trackOrderByReference,
  updateOrderTracker,
  updateOrderStatus,
  fetchTransactionById,
  initializeWalletTransaction,
  transferFromWallet,
  fetchWalletById,
  initializeOrderTransaction,
  verifyStripeOrderTransaction,
  handleStripePaymentEvent,
};
