const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { Product } = require('../models/product.model');
const { Category } = require('../models/category.model');
const { Rating } = require('../models/rating.model');
const { Order } = require('../models/order.model');

const getShopStats = catchAsync(async (req, res) => {
  const [products, categories, reviews, orders] = await Promise.all([
    Product.count({ where: { hasBeenDeleted: false } }),
    Category.count(),
    Rating.count(),
    Order.count(),
  ]);

  res.status(httpStatus.OK).send({
    success: true,
    message: 'Shop stats fetched',
    data: {
      products,
      categories,
      reviews,
      orders,
    },
  });
});

module.exports = {
  getShopStats,
};
