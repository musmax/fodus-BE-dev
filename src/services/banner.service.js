const httpStatus = require('http-status');
const { Op, Sequelize } = require('sequelize');
const { Banner } = require('../models/banner.model');
const ApiError = require('../utils/ApiError');

const emptyToNull = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
};

const toUtcDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid banner date');
  }
  return date;
};

const toIsoUtc = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const raw = String(value);
  if (raw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(raw)) {
    return new Date(raw).toISOString();
  }
  return new Date(`${raw.replace(' ', 'T')}Z`).toISOString();
};

const serializeBanner = (banner) => {
  const raw = typeof banner.toJSON === 'function' ? banner.toJSON() : banner;
  return {
    ...raw,
    start_date: toIsoUtc(raw.start_date),
    end_date: toIsoUtc(raw.end_date),
    createdAt: toIsoUtc(raw.createdAt),
    updatedAt: toIsoUtc(raw.updatedAt),
  };
};

const assertDateRange = (startDate, endDate) => {
  if (toUtcDate(endDate).getTime() <= toUtcDate(startDate).getTime()) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'End date must be after start date');
  }
};

const normalizeBody = (body) => {
  const payload = { ...body };
  if (payload.message !== undefined) payload.message = emptyToNull(payload.message);
  if (payload.image_url !== undefined) payload.image_url = emptyToNull(payload.image_url);
  if (payload.link_url !== undefined) payload.link_url = emptyToNull(payload.link_url);
  if (payload.bg_color !== undefined) payload.bg_color = emptyToNull(payload.bg_color) || '#0f5132';
  if (payload.start_date !== undefined) payload.start_date = toUtcDate(payload.start_date);
  if (payload.end_date !== undefined) payload.end_date = toUtcDate(payload.end_date);
  if (payload.priority !== undefined) payload.priority = Number(payload.priority || 0);
  return payload;
};

const fetchBannerById = async (id) => {
  const banner = await Banner.findByPk(id);
  if (!banner) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Banner not found');
  }
  return banner;
};

const fetchActiveBanners = async () => {
  const banners = await Banner.findAll({
    where: {
      is_active: true,
      start_date: { [Op.lte]: Sequelize.literal('UTC_TIMESTAMP()') },
      end_date: { [Op.gte]: Sequelize.literal('UTC_TIMESTAMP()') },
    },
    order: [
      ['priority', 'DESC'],
      ['createdAt', 'DESC'],
    ],
  });
  return banners.map(serializeBanner);
};

const fetchAllBanners = async () => {
  const banners = await Banner.findAll({
    order: [
      ['priority', 'DESC'],
      ['createdAt', 'DESC'],
    ],
  });
  return banners.map(serializeBanner);
};

const createBanner = async (body) => {
  const payload = normalizeBody(body);
  assertDateRange(payload.start_date, payload.end_date);
  const banner = await Banner.create({
    title: payload.title,
    message: payload.message || null,
    image_url: payload.image_url || null,
    link_url: payload.link_url || null,
    bg_color: payload.bg_color || '#0f5132',
    start_date: payload.start_date,
    end_date: payload.end_date,
    is_active: payload.is_active !== undefined ? payload.is_active : true,
    priority: payload.priority || 0,
  });
  return serializeBanner(banner);
};

const updateBannerById = async (id, body) => {
  const banner = await fetchBannerById(id);
  const payload = normalizeBody(body);
  const startDate = payload.start_date !== undefined ? payload.start_date : banner.start_date;
  const endDate = payload.end_date !== undefined ? payload.end_date : banner.end_date;
  assertDateRange(startDate, endDate);
  Object.assign(banner, payload);
  await banner.save();
  return serializeBanner(banner);
};

const deleteBannerById = async (id) => {
  const banner = await fetchBannerById(id);
  await banner.destroy();
};

module.exports = {
  fetchActiveBanners,
  fetchAllBanners,
  fetchBannerById,
  createBanner,
  updateBannerById,
  deleteBannerById,
};
