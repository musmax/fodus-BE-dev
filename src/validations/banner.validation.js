const Joi = require('joi');

const hexColor = Joi.string().pattern(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/);
const optionalUrl = Joi.string().uri({ allowRelative: false }).allow('', null);

const createBanner = {
  body: Joi.object().keys({
    title: Joi.string().trim().required(),
    message: Joi.string().allow('', null),
    image_url: optionalUrl,
    link_url: optionalUrl,
    bg_color: hexColor.allow('', null),
    start_date: Joi.date().iso().required(),
    end_date: Joi.date().iso().greater(Joi.ref('start_date')).required(),
    is_active: Joi.boolean(),
    priority: Joi.number().integer(),
  }),
};

const updateBanner = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
  body: Joi.object()
    .keys({
      title: Joi.string().trim(),
      message: Joi.string().allow('', null),
      image_url: optionalUrl,
      link_url: optionalUrl,
      bg_color: hexColor.allow('', null),
      start_date: Joi.date().iso(),
      end_date: Joi.date().iso(),
      is_active: Joi.boolean(),
      priority: Joi.number().integer(),
    })
    .min(1),
};

const bannerId = {
  params: Joi.object().keys({
    id: Joi.string().required(),
  }),
};

module.exports = {
  createBanner,
  updateBanner,
  bannerId,
};
