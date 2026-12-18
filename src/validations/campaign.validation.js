const Joi = require('joi');

const createCampaign = {
  body: Joi.object().keys({
    subject: Joi.string().trim().min(3).max(140).required(),
    body: Joi.string().trim().min(10).max(5000).required(),
    banner_id: Joi.number().integer().allow(null),
    audience: Joi.string().valid('all', 'selected').required(),
    emails: Joi.when('audience', {
      is: 'selected',
      then: Joi.array().items(Joi.string().email()).min(1).required(),
      otherwise: Joi.array().items(Joi.string().email()).optional(),
    }),
  }),
};

const unsubscribe = {
  query: Joi.object().keys({
    email: Joi.string().email().required(),
    token: Joi.string().trim().required(),
  }),
};

module.exports = {
  createCampaign,
  unsubscribe,
};
