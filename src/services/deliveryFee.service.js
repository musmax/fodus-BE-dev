const httpStatus = require('http-status');
const { Op } = require('sequelize');
const { DeliveryFee } = require('../models/deliveryFee.model');
const ApiError = require('../utils/ApiError');

const fetchAllDeliveryFees = async () => {
  return DeliveryFee.findAll({
    order: [['minWeight', 'ASC']],
  });
};

const fetchDeliveryFeeById = async (id) => {
  const rate = await DeliveryFee.findByPk(id);
  if (!rate) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Delivery rate not found');
  }
  return rate;
};

const assertValidRange = (minWeight, maxWeight, fee) => {
  if (Number(maxWeight) <= Number(minWeight)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Maximum weight must be higher than minimum weight');
  }
  if (Number(fee) < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Delivery fee cannot be negative');
  }
};

const assertNoOverlap = async (minWeight, maxWeight, excludeId) => {
  const where = {
    minWeight: { [Op.lte]: maxWeight },
    maxWeight: { [Op.gte]: minWeight },
  };
  if (excludeId) {
    where.id = { [Op.ne]: excludeId };
  }
  const existing = await DeliveryFee.findOne({ where });
  if (existing) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'This weight range overlaps an existing delivery rate');
  }
};

const createDeliveryFee = async (body) => {
  assertValidRange(body.minWeight, body.maxWeight, body.fee);
  await assertNoOverlap(body.minWeight, body.maxWeight);
  return DeliveryFee.create(body);
};

const updateDeliveryFeeById = async (id, body) => {
  const rate = await fetchDeliveryFeeById(id);
  const minWeight = body.minWeight !== undefined ? body.minWeight : Number(rate.minWeight);
  const maxWeight = body.maxWeight !== undefined ? body.maxWeight : Number(rate.maxWeight);
  const fee = body.fee !== undefined ? body.fee : Number(rate.fee);
  assertValidRange(minWeight, maxWeight, fee);
  await assertNoOverlap(minWeight, maxWeight, rate.id);
  Object.assign(rate, { minWeight, maxWeight, fee });
  await rate.save();
  return rate;
};

const deleteDeliveryFeeById = async (id) => {
  const rate = await fetchDeliveryFeeById(id);
  const count = await DeliveryFee.count();
  if (count <= 1) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Keep at least one delivery rate so checkout can charge a fee');
  }
  await rate.destroy();
};

module.exports = {
  fetchAllDeliveryFees,
  fetchDeliveryFeeById,
  createDeliveryFee,
  updateDeliveryFeeById,
  deleteDeliveryFeeById,
};
