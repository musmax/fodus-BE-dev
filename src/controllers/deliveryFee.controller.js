const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { deliveryFeeService } = require('../services');

const createDeliveryFee = catchAsync(async (req, res) => {
  const rate = await deliveryFeeService.createDeliveryFee(req.body);
  res.status(httpStatus.CREATED).send({
    success: true,
    message: 'Delivery rate created',
    data: rate,
  });
});

const getDeliveryFees = catchAsync(async (req, res) => {
  const rates = await deliveryFeeService.fetchAllDeliveryFees();
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Delivery rates fetched',
    data: rates,
  });
});

const updateDeliveryFeeById = catchAsync(async (req, res) => {
  const rate = await deliveryFeeService.updateDeliveryFeeById(req.params.id, req.body);
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Delivery rate updated',
    data: rate,
  });
});

const deleteDeliveryFeeById = catchAsync(async (req, res) => {
  await deliveryFeeService.deleteDeliveryFeeById(req.params.id);
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Delivery rate deleted',
  });
});

module.exports = {
  createDeliveryFee,
  getDeliveryFees,
  updateDeliveryFeeById,
  deleteDeliveryFeeById,
};
