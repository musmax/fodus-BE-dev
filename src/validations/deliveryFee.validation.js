const Joi = require('joi');

const createDeliveryFee = {
  body: Joi.object().keys({
    minWeight: Joi.number().min(0).required(),
    maxWeight: Joi.number().greater(Joi.ref('minWeight')).required(),
    fee: Joi.number().min(0).required(),
  }),
};

const updateDeliveryFeeById = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
  body: Joi.object()
    .keys({
      minWeight: Joi.number().min(0),
      maxWeight: Joi.number().min(0),
      fee: Joi.number().min(0),
    })
    .min(1),
};

const deleteDeliveryFeeById = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
};

module.exports = {
  createDeliveryFee,
  updateDeliveryFeeById,
  deleteDeliveryFeeById,
};
