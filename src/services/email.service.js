const nodemailer = require('nodemailer');
const { baseUrl } = require('../config/config').frontendurl;
const config = require('../config/config');
const logger = require('../config/logger');
const { User } = require('../models/user.model');
const { convertTemplateToMessage, getMessageTemplateByTitle } = require('./message_template.service');
const {
  PICKUP_AREA,
  PICKUP_FEE_NOTE,
  isPickupOrder,
  getLineUnitPrice,
  getLineName,
  getLinesSubtotal,
  getOrderDeliveryFee,
} = require('../utils/orderDetails');

const BRAND = {
  name: 'Fodus Foods',
  tagline: 'Homemade with style',
  green: '#1B4232',
  gold: '#C5A55D',
  cream: '#F9F3E6',
  site: 'https://fodusfoods.com',
  supportEmail: 'fodusfoods@gmail.com',
};

const OWNER_EMAIL = process.env.OWNER_EMAIL || config.email.from || 'fodusfoods@gmail.com';

const transport = nodemailer.createTransport(config.email.smtp);
/* istanbul ignore next */
if (config.env !== 'test') {
  transport
    .verify()
    .then(() => logger.info('Connected to email server'))
    .catch(() => logger.warn('Unable to connect to email server. Make sure you have configured the SMTP options in .env'));
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const normalizeOrder = (orderData) => {
  const raw = typeof orderData?.toJSON === 'function' ? orderData.toJSON() : orderData;
  return {
    orderId: raw.id,
    amount: Number(raw.amount || 0),
    fulfilmentMethod: isPickupOrder(raw) ? 'pickup' : 'delivery',
    deliveryFee: raw.deliveryFee,
    deliveryAddress: raw.deliveryAddress || '',
    reference: raw.reference || '',
    firstName: raw.firstName || '',
    lastName: raw.lastName || '',
    email: raw.email || '',
    phoneNumber: raw.phoneNumber || '',
    postCode: raw.postCode || '',
    townOrCity: raw.townOrCity || '',
    state: raw.state || '',
    createdAt: raw.createdAt || new Date(),
    orderProducts: raw.order_product || raw.orderProducts || [],
    transaction: raw.order_transaction || raw.transaction || null,
  };
};

const formatOrderDate = (createdAt) =>
  new Date(createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

const buildProductsRows = (orderProducts) => {
  if (!orderProducts?.length) return '';
  return orderProducts
    .map((item) => {
      const qty = Number(item.quantity || 0);
      const price = getLineUnitPrice(item);
      const lineTotal = price * qty;
      return `
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #ebe6da;color:${BRAND.green};font-weight:600;">
            ${escapeHtml(getLineName(item))}
          </td>
          <td style="padding:14px 0;border-bottom:1px solid #ebe6da;text-align:center;color:#555;">${qty}</td>
          <td style="padding:14px 0;border-bottom:1px solid #ebe6da;text-align:right;color:#555;">£${price.toFixed(2)}</td>
          <td style="padding:14px 0;border-bottom:1px solid #ebe6da;text-align:right;font-weight:700;color:${BRAND.green};">£${lineTotal.toFixed(2)}</td>
        </tr>`;
    })
    .join('');
};

const calcSubtotal = (orderProducts, fallbackAmount) => {
  if (!orderProducts?.length) return Number(fallbackAmount || 0);
  return getLinesSubtotal(orderProducts);
};

const buildFulfilmentHtml = (order, addressHtml) => {
  const pickup = isPickupOrder(order);
  return `
    <div style="margin-top:22px;">
      <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;">${pickup ? 'Self-pickup' : 'Delivery address'}</div>
      ${pickup ? `<p style="margin:10px 0 0 0;font-size:14px;line-height:1.7;color:#516159;"><strong>Pickup area:</strong> ${PICKUP_AREA}</p>` : ''}
      <p style="margin:10px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">${addressHtml}</p>
      ${pickup ? `<p style="margin:14px 0 0 0;padding:12px 14px;background:#fff8e8;border:1px solid #f0e0b8;border-radius:12px;font-size:13px;line-height:1.6;color:#7a5b12;">${PICKUP_FEE_NOTE}</p>` : ''}
    </div>`;
};

const buildAddressHtml = ({ firstName, lastName, deliveryAddress, townOrCity, state, postCode, phoneNumber, email }) =>
  [
    `${firstName || ''} ${lastName || ''}`.trim(),
    deliveryAddress,
    [townOrCity, state].filter(Boolean).join(', '),
    postCode,
    deliveryAddress ? 'United Kingdom' : '',
    phoneNumber,
    email,
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join('<br>');

const emailShell = ({ title, preheader, bodyHtml }) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f3efe6;font-family:Georgia,'Times New Roman',serif;color:${BRAND.green};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3efe6;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 12px 40px rgba(27,66,50,0.12);">
          <tr>
            <td style="background:${BRAND.green};padding:28px 32px;text-align:center;">
              <div style="font-size:28px;letter-spacing:0.04em;font-weight:700;color:#ffffff;">${BRAND.name}</div>
              <div style="margin-top:6px;font-size:14px;color:${BRAND.gold};font-style:italic;">${BRAND.tagline}</div>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background:${BRAND.gold};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 28px 12px 28px;font-family:Arial,Helvetica,sans-serif;color:#24352d;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 32px 28px;font-family:Arial,Helvetica,sans-serif;">
              <div style="background:${BRAND.cream};border-radius:14px;padding:18px 20px;text-align:center;color:${BRAND.green};">
                <div style="font-weight:700;font-size:15px;">${BRAND.name}</div>
                <div style="margin-top:4px;font-size:13px;color:#5b6b63;font-style:italic;">${BRAND.tagline}.</div>
                <div style="margin-top:10px;font-size:13px;color:#5b6b63;">Website: <a href="${BRAND.site}" style="color:${BRAND.green};font-weight:700;text-decoration:none;">www.fodusfoods.com</a></div>
                <div style="margin-top:4px;font-size:13px;color:#5b6b63;">Email: ${BRAND.supportEmail}</div>
                <div style="margin-top:4px;font-size:13px;color:#5b6b63;">Instagram: @fodusfoods</div>
                <div style="margin-top:10px;font-size:13px;color:${BRAND.green};">Good food. Homemade with love. Delivered with care.</div>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

/**
 * Send an email
 * @param {string} to
 * @param {string} subject
 * @param {string} text
 * @returns {Promise}
 */
const sendEmail = async (to, subject, text) => {
  try {
    const msg = { from: `"${BRAND.name}" <${config.email.from}>`, to, subject, text };
    await transport.sendMail(msg);
  } catch (error) {
    logger.info(error);
  }
};

/**
 * Send reset password email
 * @param {string} to
 * @param {string} token
 * @returns {Promise}
 */
const sendResetPasswordEmail = async (to, token) => {
  const {
    dataValues: { emailSubject, emailBody },
  } = await getMessageTemplateByTitle('Reset_Password');

  const user = await User.findOne({ where: { email: to } });
  const text = await convertTemplateToMessage(emailBody, {
    firstName: user.dataValues.firstName,
    token,
  });

  await sendEmail(to, emailSubject, text);
};

/**
 * Send verification email
 * @param {string} to
 * @param {string} token
 * @returns {Promise}
 */
const sendVerificationEmail = async (to, token) => {
  const subject = 'Email Verification';
  const verificationEmailUrl = `${baseUrl}/verify-email?token=${token}`;
  const text = `Dear user,
To verify your email, click on this link: ${verificationEmailUrl}
If you did not create an account, then ignore this email.`;
  await sendEmail(to, subject, text);
};

/**
 * send confirmation email
 */
const sendConfirmationEmail = async (to, emailSubject, text) => {
  await sendEmail(to, emailSubject, text);
};

const buildCustomerOrderHtml = (order) => {
  const {
    orderId,
    amount,
    reference,
    firstName,
    lastName,
    email,
    phoneNumber,
    postCode,
    townOrCity,
    state,
    deliveryAddress,
    createdAt,
    orderProducts,
    transaction,
  } = order;

  const orderDate = formatOrderDate(createdAt);
  const subtotal = calcSubtotal(orderProducts, amount);
  const pickup = isPickupOrder(order);
  const deliveryFee = getOrderDeliveryFee(order, orderProducts);
  const paymentMethod = transaction?.paymentMethod || 'Online payment';
  const isStripe = String(paymentMethod).toLowerCase() === 'stripe';
  const productsHtml = buildProductsRows(orderProducts);
  const billingAddress = buildAddressHtml({
    firstName,
    lastName,
    deliveryAddress,
    townOrCity,
    state,
    postCode,
    phoneNumber,
    email,
  });

  const statusBanner = isStripe
    ? `<div style="background:#eaf6ef;border:1px solid #cfe8d8;border-radius:12px;padding:14px 16px;margin:18px 0;color:${BRAND.green};">
         Payment received. We are preparing your order for ${pickup ? 'pickup' : 'delivery'}.
       </div>`
    : `<div style="background:#fff8e8;border:1px solid #f0e0b8;border-radius:12px;padding:14px 16px;margin:18px 0;color:#7a5b12;">
         Your order is on hold until payment is confirmed.
       </div>`;

  const bodyHtml = `
    <h1 style="margin:0 0 8px 0;font-size:26px;line-height:1.25;color:${BRAND.green};">Thank you for your order</h1>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#516159;">Hi ${escapeHtml(firstName || 'there')}, we’ve received your order from <strong>${BRAND.name}</strong>.</p>

    <div style="margin:22px 0;background:${BRAND.cream};border-radius:14px;padding:16px 18px;text-align:center;">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#7a6a45;">Order reference</div>
      <div style="margin-top:6px;font-size:20px;font-weight:700;color:${BRAND.green};">${escapeHtml(reference || `#${orderId}`)}</div>
      <div style="margin-top:4px;font-size:13px;color:#6b7a72;">Order #${escapeHtml(orderId)} · ${escapeHtml(orderDate)}</div>
    </div>

    ${statusBanner}

    ${
      productsHtml
        ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:8px;border-collapse:collapse;">
            <thead>
              <tr>
                <th align="left" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Product</th>
                <th align="center" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Qty</th>
                <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Price</th>
                <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Total</th>
              </tr>
            </thead>
            <tbody>${productsHtml}</tbody>
          </table>`
        : `<p style="color:#516159;">Your order details are being prepared.</p>`
    }

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;background:${BRAND.cream};border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;font-size:14px;color:#516159;">Subtotal</td>
        <td style="padding:16px 18px;font-size:14px;text-align:right;color:${BRAND.green};">£${subtotal.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding:0 18px 16px 18px;font-size:14px;color:#516159;">${pickup ? 'Self-pickup' : 'Delivery'}</td>
        <td style="padding:0 18px 16px 18px;font-size:14px;text-align:right;color:${BRAND.green};">£${deliveryFee.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding:0 18px 16px 18px;font-size:14px;color:#516159;">Payment</td>
        <td style="padding:0 18px 16px 18px;font-size:14px;text-align:right;color:${BRAND.green};text-transform:capitalize;">${escapeHtml(paymentMethod)}</td>
      </tr>
      <tr>
        <td style="padding:14px 18px;border-top:1px solid #e5dcc8;font-size:16px;font-weight:700;color:${BRAND.green};">Total</td>
        <td style="padding:14px 18px;border-top:1px solid #e5dcc8;font-size:18px;font-weight:700;text-align:right;color:${BRAND.green};">£${Number(amount).toFixed(2)}</td>
      </tr>
    </table>

    ${buildFulfilmentHtml(order, billingAddress)}

    <p style="margin:24px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
      ${pickup ? 'We will email you when your order is ready for pickup.' : 'We look forward to bringing your Fodus Foods order to you soon.'}
    </p>
  `;

  return emailShell({
    title: `Order Confirmation - #${orderId}`,
    preheader: `Your Fodus Foods order #${orderId} is confirmed`,
    bodyHtml,
  });
};

const buildOwnerOrderHtml = (order) => {
  const {
    orderId,
    amount,
    reference,
    firstName,
    lastName,
    email,
    phoneNumber,
    postCode,
    townOrCity,
    state,
    deliveryAddress,
    createdAt,
    orderProducts,
    transaction,
  } = order;

  const orderDate = formatOrderDate(createdAt);
  const subtotal = calcSubtotal(orderProducts, amount);
  const pickup = isPickupOrder(order);
  const deliveryFee = getOrderDeliveryFee(order, orderProducts);
  const paymentMethod = transaction?.paymentMethod || 'Not specified';
  const productsHtml = buildProductsRows(orderProducts);
  const customerAddress = buildAddressHtml({
    firstName,
    lastName,
    deliveryAddress,
    townOrCity,
    state,
    postCode,
    phoneNumber,
    email,
  });

  const bodyHtml = `
    <h1 style="margin:0 0 8px 0;font-size:26px;line-height:1.25;color:${BRAND.green};">New order received</h1>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#516159;">A customer just placed an order on <strong>${BRAND.name}</strong>.</p>

    <div style="margin:22px 0;background:${BRAND.cream};border-radius:14px;padding:16px 18px;">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#7a6a45;">Order</div>
      <div style="margin-top:6px;font-size:20px;font-weight:700;color:${BRAND.green};">#${escapeHtml(orderId)} · ${escapeHtml(reference || 'No reference')}</div>
      <div style="margin-top:4px;font-size:13px;color:#6b7a72;">${escapeHtml(orderDate)} · £${Number(amount).toFixed(2)}</div>
    </div>

    <div style="background:#fff8e8;border:1px solid #f0e0b8;border-radius:12px;padding:14px 16px;margin:0 0 18px 0;color:#7a5b12;">
      ${pickup ? 'Self-pickup order: prepare this order and arrange collection with the customer.' : 'Action needed: prepare this order and arrange delivery.'}
    </div>

    <div style="margin-bottom:18px;">
      <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;">Customer</div>
      <p style="margin:10px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
        <strong>${escapeHtml(`${firstName || ''} ${lastName || ''}`.trim())}</strong><br>
        ${escapeHtml(email)}<br>
        ${escapeHtml(phoneNumber)}
      </p>
    </div>

    ${
      productsHtml
        ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
            <thead>
              <tr>
                <th align="left" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Product</th>
                <th align="center" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Qty</th>
                <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Price</th>
                <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Total</th>
              </tr>
            </thead>
            <tbody>${productsHtml}</tbody>
          </table>`
        : ''
    }

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;background:${BRAND.cream};border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;font-size:14px;color:#516159;">Subtotal</td>
        <td style="padding:16px 18px;font-size:14px;text-align:right;color:${BRAND.green};">£${subtotal.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding:0 18px 16px 18px;font-size:14px;color:#516159;">${pickup ? 'Self-pickup' : 'Delivery'}</td>
        <td style="padding:0 18px 16px 18px;font-size:14px;text-align:right;color:${BRAND.green};">£${deliveryFee.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding:0 18px 16px 18px;font-size:14px;color:#516159;">Payment</td>
        <td style="padding:0 18px 16px 18px;font-size:14px;text-align:right;color:${BRAND.green};text-transform:capitalize;">${escapeHtml(paymentMethod)}</td>
      </tr>
      <tr>
        <td style="padding:14px 18px;border-top:1px solid #e5dcc8;font-size:16px;font-weight:700;color:${BRAND.green};">Total</td>
        <td style="padding:14px 18px;border-top:1px solid #e5dcc8;font-size:18px;font-weight:700;text-align:right;color:${BRAND.green};">£${Number(amount).toFixed(2)}</td>
      </tr>
    </table>

    ${buildFulfilmentHtml(order, customerAddress)}
  `;

  return emailShell({
    title: `New Order #${orderId}`,
    preheader: `New Fodus Foods order #${orderId} from ${firstName || 'a customer'}`,
    bodyHtml,
  });
};

/**
 * Send order confirmation email with detailed order information
 * @param {Object} orderData - Complete order data with products and transaction info
 * @returns {Promise}
 */
const sendOrderConfirmationEmail = async (orderData) => {
  try {
    const order = normalizeOrder(orderData);
    if (!order.email) {
      throw new Error(`No customer email found for order #${order.orderId}`);
    }

    const subject = `Order confirmed · #${order.orderId} · ${BRAND.name}`;
    const htmlContent = buildCustomerOrderHtml(order);

    await transport.sendMail({
      from: `"${BRAND.name}" <${config.email.from}>`,
      to: order.email,
      subject,
      html: htmlContent,
    });

    logger.info(`Order confirmation email sent to ${order.email} for order #${order.orderId}`);
  } catch (error) {
    logger.error('Error sending order confirmation email:', error);
    throw error;
  }
};

/**
 * Send order notification email to platform owner
 * @param {Object} orderData - Complete order data with products and transaction info
 * @returns {Promise}
 */
const sendOrderNotificationToOwner = async (orderData) => {
  try {
    const order = normalizeOrder(orderData);
    const subject = `New order #${order.orderId} · ${order.firstName || ''} ${order.lastName || ''} · ${BRAND.name}`.trim();
    const htmlContent = buildOwnerOrderHtml(order);

    await transport.sendMail({
      from: `"${BRAND.name}" <${config.email.from}>`,
      to: OWNER_EMAIL,
      subject,
      html: htmlContent,
    });

    logger.info(`Order notification sent to owner (${OWNER_EMAIL}) for order #${order.orderId}`);
  } catch (error) {
    logger.error('Error sending order notification to owner:', error);
    throw error;
  }
};

const buildOrderItemsTable = (orderProducts) => {
  const productsHtml = buildProductsRows(orderProducts);
  if (!productsHtml) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:8px;border-collapse:collapse;">
    <thead>
      <tr>
        <th align="left" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Product</th>
        <th align="center" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Qty</th>
        <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Price</th>
        <th align="right" style="padding:0 0 10px 0;border-bottom:2px solid ${BRAND.gold};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;">Total</th>
      </tr>
    </thead>
    <tbody>${productsHtml}</tbody>
  </table>`;
};

const buildOutForDeliveryHtml = (order) => {
  const {
    orderId,
    amount,
    reference,
    firstName,
    lastName,
    phoneNumber,
    postCode,
    townOrCity,
    state,
    deliveryAddress,
    createdAt,
    orderProducts,
  } = order;

  const customerName = `${firstName || ''} ${lastName || ''}`.trim() || 'there';
  const addressHtml = [
    customerName === 'there' ? '' : customerName,
    deliveryAddress,
    [townOrCity, state].filter(Boolean).join(', '),
    postCode,
    phoneNumber,
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join('<br>');

  const bodyHtml = `
    <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.25;color:${BRAND.green};text-align:center;">Your order is on its way!</h1>
    <p style="margin:0 0 12px 0;font-size:15px;line-height:1.7;color:#516159;">
      Hello ${escapeHtml(customerName)},
    </p>
    <p style="margin:0 0 12px 0;font-size:15px;line-height:1.7;color:#516159;">
      Good news! Your Fodus Foods order has been carefully packed and dispatched from our kitchen. It’s now on its way to you!
    </p>
    <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#516159;">
      Thank you for choosing Fodus Foods. We truly appreciate your order and are delighted to bring a taste of homemade goodness straight to your doorstep.
    </p>

    <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;margin:8px 0 12px 0;">Your order details</div>
    <div style="background:${BRAND.cream};border-radius:14px;padding:16px 18px;margin:0 0 18px 0;">
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order reference:</strong> ${escapeHtml(reference || `#${orderId}`)}</div>
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order number:</strong> ${escapeHtml(orderId)}</div>
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order date:</strong> ${escapeHtml(formatOrderDate(createdAt))}</div>
    </div>

    <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;margin:0 0 8px 0;">Order summary</div>
    ${buildOrderItemsTable(orderProducts)}
    <div style="margin-top:12px;font-size:16px;font-weight:700;color:${BRAND.green};text-align:right;">Total: £${Number(amount || 0).toFixed(2)}</div>

    <div style="margin-top:22px;">
      <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;">Your delivery</div>
      <div style="margin-top:10px;font-size:14px;color:#516159;font-weight:700;">Delivery address:</div>
      <p style="margin:8px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">${addressHtml}</p>
      <p style="margin:14px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
        Kindly check your inbox and spam for delivery updates.
      </p>
    </div>

    <div style="margin-top:26px;">
      <div style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#7a6a45;font-weight:700;">Thank you for choosing Fodus Foods</div>
      <p style="margin:10px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
        Every order means so much to us. Thank you for supporting our business and allowing us to bring a little homemade comfort to your table.
      </p>
      <p style="margin:10px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
        We hope you enjoy every bite!
      </p>
    </div>
  `;

  return emailShell({
    title: `Your order is on its way! · #${orderId}`,
    preheader: `Your Fodus Foods order #${orderId} is on its way`,
    bodyHtml,
  });
};

const buildReadyForPickupHtml = (order) => {
  const { orderId, amount, reference, firstName, lastName, phoneNumber, createdAt, orderProducts } = order;
  const customerName = `${firstName || ''} ${lastName || ''}`.trim();
  const contactHtml = [customerName, phoneNumber].filter(Boolean).map(escapeHtml).join('<br>');

  const bodyHtml = `
    <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.25;color:${BRAND.green};text-align:center;">Your order is ready for pickup!</h1>
    <p style="margin:0 0 12px 0;font-size:15px;line-height:1.7;color:#516159;">
      Hello ${escapeHtml(customerName || 'there')},
    </p>
    <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#516159;">
      Good news! Your Fodus Foods order has been carefully packed and is ready. Please reply to this email to arrange when and how you will receive it.
    </p>

    <div style="background:${BRAND.cream};border-radius:14px;padding:16px 18px;margin:0 0 18px 0;">
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order reference:</strong> ${escapeHtml(reference || `#${orderId}`)}</div>
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order number:</strong> ${escapeHtml(orderId)}</div>
      <div style="font-size:14px;line-height:1.8;color:#516159;"><strong>Order date:</strong> ${escapeHtml(formatOrderDate(createdAt))}</div>
    </div>

    ${buildOrderItemsTable(orderProducts)}
    <div style="margin-top:12px;font-size:16px;font-weight:700;color:${BRAND.green};text-align:right;">Total: £${Number(amount || 0).toFixed(2)}</div>

    ${buildFulfilmentHtml(order, contactHtml)}

    <p style="margin:24px 0 0 0;font-size:14px;line-height:1.7;color:#516159;">
      Thank you for choosing Fodus Foods. We hope you enjoy every bite!
    </p>
  `;

  return emailShell({
    title: `Your order is ready for pickup · #${orderId}`,
    preheader: `Your Fodus Foods order #${orderId} is ready for pickup`,
    bodyHtml,
  });
};

const buildDeliveredThankYouHtml = (order) => {
  const { orderId, reference, firstName, createdAt, orderProducts } = order;
  const pickup = isPickupOrder(order);
  const firstItem = (orderProducts || [])
    .map((item) => item.product_order?.name || item.product?.name)
    .filter(Boolean)[0];

  const bodyHtml = `
    <div style="text-align:center;margin-bottom:8px;">
      <div style="display:inline-block;background:${BRAND.cream};color:${BRAND.gold};border-radius:999px;padding:6px 14px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;font-weight:700;">${pickup ? 'Completed' : 'Delivered'}</div>
    </div>
    <h1 style="margin:10px 0 8px 0;font-size:28px;line-height:1.25;color:${BRAND.green};text-align:center;">Thank you for patronising us</h1>
    <p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:#516159;text-align:center;">
      Hi ${escapeHtml(firstName || 'there')}, your order ${pickup ? 'is complete' : 'has been delivered'}. Thank you for supporting ${BRAND.name}.
    </p>

    <div style="background:${BRAND.cream};border-radius:16px;padding:20px 18px;text-align:center;margin:0 0 20px 0;">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#7a6a45;">Order reference</div>
      <div style="margin-top:6px;font-size:22px;font-weight:700;color:${BRAND.green};">${escapeHtml(reference || `#${orderId}`)}</div>
      <div style="margin-top:4px;font-size:13px;color:#6b7a72;">Order #${escapeHtml(orderId)} · ${escapeHtml(formatOrderDate(createdAt))}</div>
    </div>

    <div style="background:#eaf6ef;border:1px solid #cfe8d8;border-radius:12px;padding:16px 18px;margin:0 0 20px 0;color:${BRAND.green};">
      We hope you enjoy every bite${firstItem ? ` of your ${escapeHtml(firstItem)}` : ''}. If anything is not quite right, reply to this email and we will help.
    </div>

    ${buildOrderItemsTable(orderProducts)}

    <div style="text-align:center;margin-top:26px;">
      <a href="${BRAND.site}" style="display:inline-block;background:${BRAND.green};color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">
        Order again
      </a>
    </div>

    <p style="margin:24px 0 0 0;font-size:14px;line-height:1.7;color:#516159;text-align:center;">
      With warmth from the ${BRAND.name} kitchen.
    </p>
  `;

  return emailShell({
    title: `Thank you from ${BRAND.name}`,
    preheader: `Thank you for ordering from Fodus Foods. Your order #${orderId} ${pickup ? 'is complete' : 'has been delivered'}.`,
    bodyHtml,
  });
};

const sendCustomerStatusEmail = async ({ orderData, subject, html, logLabel }) => {
  const order = normalizeOrder(orderData);
  if (!order.email) {
    throw new Error(`No customer email found for order #${order.orderId}`);
  }

  await transport.sendMail({
    from: `"${BRAND.name}" <${config.email.from}>`,
    to: order.email,
    subject,
    html,
  });

  logger.info(`${logLabel} sent to ${order.email} for order #${order.orderId}`);
};

const sendOrderOutForDeliveryEmail = async (orderData) => {
  try {
    const order = normalizeOrder(orderData);
    const pickup = isPickupOrder(order);
    await sendCustomerStatusEmail({
      orderData,
      subject: `${pickup ? 'Your order is ready for pickup!' : 'Your order is on its way!'} · #${order.orderId} · ${BRAND.name}`,
      html: pickup ? buildReadyForPickupHtml(order) : buildOutForDeliveryHtml(order),
      logLabel: pickup ? 'Ready for pickup email' : 'Out for delivery email',
    });
  } catch (error) {
    logger.error('Error sending out for delivery email:', error);
    throw error;
  }
};

const sendOrderDeliveredThankYouEmail = async (orderData) => {
  try {
    const order = normalizeOrder(orderData);
    await sendCustomerStatusEmail({
      orderData,
      subject: `Thank you for patronising us · #${order.orderId} · ${BRAND.name}`,
      html: buildDeliveredThankYouHtml(order),
      logLabel: 'Delivered thank-you email',
    });
  } catch (error) {
    logger.error('Error sending delivered thank-you email:', error);
    throw error;
  }
};

const bodyToHtml = (body) =>
  String(body || '')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;color:#516159;">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`
    )
    .join('');

const buildCampaignHtml = ({ firstName, subject, body, banner, unsubscribeUrl }) => {
  const shopUrl = banner?.link_url || BRAND.site;
  const bannerHtml = banner
    ? `
    <div style="margin:8px 0 22px 0;border-radius:16px;overflow:hidden;background:${escapeHtml(banner.bg_color || BRAND.green)};">
      ${
        banner.image_url
          ? `<a href="${escapeHtml(shopUrl)}" style="display:block;"><img src="${escapeHtml(banner.image_url)}" alt="${escapeHtml(banner.title || 'Fodus Foods')}" style="display:block;width:100%;max-height:240px;object-fit:cover;border:0;"></a>`
          : ''
      }
      <div style="padding:16px 18px;color:#ffffff;">
        <div style="font-size:18px;font-weight:700;">${escapeHtml(banner.title || '')}</div>
        ${banner.message ? `<div style="margin-top:6px;font-size:14px;line-height:1.6;color:#f4efe4;">${escapeHtml(banner.message)}</div>` : ''}
      </div>
    </div>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;color:${BRAND.green};">Hi ${escapeHtml(firstName || 'there')},</p>
    ${bodyToHtml(body)}
    ${bannerHtml}
    <div style="text-align:center;margin:26px 0 8px 0;">
      <a href="${escapeHtml(shopUrl)}" style="display:inline-block;background:${BRAND.green};color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;">
        Visit Fodus Foods
      </a>
    </div>
    <p style="margin:24px 0 0 0;font-size:12px;line-height:1.6;color:#7a8680;text-align:center;">
      You are receiving this because you shop with ${BRAND.name}.
      <a href="${escapeHtml(unsubscribeUrl)}" style="color:${BRAND.green};">Unsubscribe from campaign emails</a>
    </p>
  `;

  return emailShell({
    title: subject,
    preheader: String(body || '').replace(/\s+/g, ' ').slice(0, 120),
    bodyHtml,
  });
};

const sendCampaignEmail = async ({ to, firstName, subject, body, banner, unsubscribeUrl }) => {
  await transport.sendMail({
    from: `"${BRAND.name}" <${config.email.from}>`,
    to,
    subject,
    html: buildCampaignHtml({ firstName, subject, body, banner, unsubscribeUrl }),
  });
  logger.info(`Campaign email sent to ${to}`);
};

module.exports = {
  transport,
  sendEmail,
  sendResetPasswordEmail,
  sendVerificationEmail,
  sendConfirmationEmail,
  sendOrderConfirmationEmail,
  sendOrderNotificationToOwner,
  sendOrderOutForDeliveryEmail,
  sendOrderDeliveredThankYouEmail,
  sendCampaignEmail,
  buildCampaignHtml,
  // exported for local preview generation
  buildCustomerOrderHtml,
  buildOwnerOrderHtml,
  buildOutForDeliveryHtml,
  buildDeliveredThankYouHtml,
  BRAND,
  OWNER_EMAIL,
};
