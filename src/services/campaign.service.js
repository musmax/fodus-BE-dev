const crypto = require('crypto');
const httpStatus = require('http-status');
const { Op } = require('sequelize');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');
const { Campaign } = require('../models/campaign.model');
const { CampaignUnsubscribe } = require('../models/campaignUnsubscribe.model');
const { Order } = require('../models/order.model');
const { User } = require('../models/user.model');
const { Banner } = require('../models/banner.model');
const { sendCampaignEmail, BRAND } = require('./email.service');

const SEND_GAP_MS = 350;
const delivering = new Set();

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const frontendBase = () => (config.frontendurl?.baseUrl || BRAND.site).replace(/\/$/, '');

const unsubscribeToken = (email) =>
  crypto.createHmac('sha256', config.jwt.secret).update(normalizeEmail(email)).digest('hex');

const unsubscribeUrl = (email) => {
  const params = new URLSearchParams({
    email: normalizeEmail(email),
    token: unsubscribeToken(email),
  });
  return `${frontendBase()}/unsubscribe?${params.toString()}`;
};

const tokensMatch = (email, token) => {
  const expected = unsubscribeToken(email);
  const given = String(token || '');
  if (expected.length !== given.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
};

const serializeCampaign = (campaign) => {
  const raw = typeof campaign.toJSON === 'function' ? campaign.toJSON() : campaign;
  return {
    id: raw.id,
    subject: raw.subject,
    body: raw.body,
    banner_id: raw.banner_id,
    audience: raw.audience,
    recipient_count: raw.recipient_count,
    sent_count: raw.sent_count,
    failed_count: raw.failed_count,
    status: raw.status,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
};

const listUnsubscribed = async () => {
  const rows = await CampaignUnsubscribe.findAll({ attributes: ['email'] });
  return new Set(rows.map((row) => normalizeEmail(row.email)));
};

const listRecipients = async () => {
  const [orders, users, unsubscribed] = await Promise.all([
    Order.findAll({
      attributes: ['email', 'firstName', 'lastName', 'createdAt'],
      where: { email: { [Op.ne]: null } },
      order: [['createdAt', 'DESC']],
    }),
    User.findAll({
      attributes: ['email', 'firstname', 'lastname'],
      where: { userType: 'user', isDeleted: false },
    }),
    listUnsubscribed(),
  ]);

  const recipients = new Map();

  orders.forEach((order) => {
    const email = normalizeEmail(order.email);
    if (!email || unsubscribed.has(email) || recipients.has(email)) return;
    recipients.set(email, {
      email,
      firstName: order.firstName || '',
      lastName: order.lastName || '',
    });
  });

  users.forEach((user) => {
    const email = normalizeEmail(user.email);
    if (!email || unsubscribed.has(email) || recipients.has(email)) return;
    recipients.set(email, {
      email,
      firstName: user.firstname || '',
      lastName: user.lastname || '',
    });
  });

  return Array.from(recipients.values()).sort((a, b) => a.email.localeCompare(b.email));
};

const fetchCampaigns = async () => {
  const campaigns = await Campaign.findAll({ order: [['createdAt', 'DESC']] });
  return campaigns.map(serializeCampaign);
};

const resolveBanner = async (bannerId) => {
  if (!bannerId) return null;
  const banner = await Banner.findByPk(bannerId);
  if (!banner) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'That banner is no longer available');
  }
  return banner;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const deliverCampaign = async (campaignId) => {
  if (delivering.has(campaignId)) return;
  delivering.add(campaignId);

  try {
    const campaign = await Campaign.findByPk(campaignId);
    if (!campaign || campaign.status !== 'sending') return;

    const recipients = await listRecipients();
    const byEmail = new Map(recipients.map((item) => [item.email, item]));
    const banner = campaign.banner_id ? await Banner.findByPk(campaign.banner_id) : null;
    const alreadySent = new Set((campaign.sent_emails || []).map(normalizeEmail));
    const emails = (campaign.recipient_emails || []).map(normalizeEmail).filter(Boolean);

    let sentCount = alreadySent.size;
    let failedCount = 0;

    for (const email of emails) {
      if (alreadySent.has(email)) continue;
      const recipient = byEmail.get(email);
      if (!recipient) {
        failedCount += 1;
        continue;
      }

      try {
        await sendCampaignEmail({
          to: email,
          firstName: recipient.firstName,
          subject: campaign.subject,
          body: campaign.body,
          banner,
          unsubscribeUrl: unsubscribeUrl(email),
        });
        alreadySent.add(email);
        sentCount += 1;
      } catch (error) {
        failedCount += 1;
        logger.error(`Campaign ${campaign.id} failed for ${email}: ${error.message}`);
      }

      campaign.sent_emails = Array.from(alreadySent);
      campaign.sent_count = sentCount;
      campaign.failed_count = failedCount;
      await campaign.save();
      await sleep(SEND_GAP_MS);
    }

    campaign.sent_count = sentCount;
    campaign.failed_count = failedCount;
    campaign.status = sentCount === 0 ? 'failed' : 'sent';
    await campaign.save();
  } catch (error) {
    logger.error(`Campaign ${campaignId} stopped: ${error.message}`);
    const campaign = await Campaign.findByPk(campaignId);
    if (campaign && campaign.status === 'sending') {
      campaign.status = campaign.sent_count > 0 ? 'sent' : 'failed';
      await campaign.save();
    }
  } finally {
    delivering.delete(campaignId);
  }
};

const createCampaign = async (body) => {
  const recipients = await listRecipients();
  const recipientMap = new Map(recipients.map((item) => [item.email, item]));
  await resolveBanner(body.banner_id);

  let emails = [];
  if (body.audience === 'all') {
    emails = recipients.map((item) => item.email);
  } else {
    emails = [...new Set((body.emails || []).map(normalizeEmail))];
    const unknown = emails.filter((email) => !recipientMap.has(email));
    if (unknown.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Some selected customers are no longer available');
    }
  }

  if (!emails.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'There are no customers to email');
  }

  const campaign = await Campaign.create({
    subject: body.subject.trim(),
    body: body.body.trim(),
    banner_id: body.banner_id || null,
    audience: body.audience,
    recipient_emails: emails,
    sent_emails: [],
    recipient_count: emails.length,
    sent_count: 0,
    failed_count: 0,
    status: 'sending',
  });

  setImmediate(() => {
    deliverCampaign(campaign.id);
  });

  return serializeCampaign(campaign);
};

const unsubscribe = async (email, token) => {
  const normalized = normalizeEmail(email);
  if (!tokensMatch(normalized, token)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'This unsubscribe link is invalid');
  }

  await CampaignUnsubscribe.findOrCreate({
    where: { email: normalized },
    defaults: { email: normalized },
  });
};

const resumeSendingCampaigns = async () => {
  const pending = await Campaign.findAll({ where: { status: 'sending' } });
  pending.forEach((campaign) => {
    setImmediate(() => deliverCampaign(campaign.id));
  });
};

module.exports = {
  listRecipients,
  fetchCampaigns,
  createCampaign,
  unsubscribe,
  resumeSendingCampaigns,
};
