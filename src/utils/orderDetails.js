const PICKUP_AREA = 'Preston and environs';

const PICKUP_FEE_NOTE =
  'No delivery fee has been charged. Depending on how you receive your order, for example if we send it to you by taxi, an additional fee may apply. This is paid separately.';

const isPickupOrder = (order) => Boolean(order) && order.fulfilmentMethod === 'pickup';

/**
 * Price paid for one unit. Orders saved before unitPrice existed fall back to
 * the current price of the variation, then of the product.
 */
const getLineUnitPrice = (item) => {
  if (item.unitPrice !== null && item.unitPrice !== undefined) {
    return Number(item.unitPrice);
  }
  const product = item.product_order || item.product || {};
  const requested = String(item.variation || '').trim().toLowerCase();
  if (requested && Array.isArray(product.product_variation_prices)) {
    const match = product.product_variation_prices.find(
      (variation) => String(variation.variety_name || '').trim().toLowerCase() === requested
    );
    if (match && Number.isFinite(Number(match.price))) {
      return Number(match.price);
    }
  }
  return Number(product.price || 0);
};

const getLineName = (item) => {
  const product = item.product_order || item.product || {};
  const name = product.name || 'Product';
  return item.variation ? `${name} (${item.variation})` : name;
};

const getLinesSubtotal = (items) =>
  Number((items || []).reduce((total, item) => total + getLineUnitPrice(item) * Number(item.quantity || 0), 0).toFixed(2));

const getOrderDeliveryFee = (order, items) => {
  if (isPickupOrder(order)) return 0;
  if (order.deliveryFee !== null && order.deliveryFee !== undefined) {
    return Number(order.deliveryFee);
  }
  if (!items || !items.length) return 0;
  return Math.max(0, Number((Number(order.amount || 0) - getLinesSubtotal(items)).toFixed(2)));
};

module.exports = {
  PICKUP_AREA,
  PICKUP_FEE_NOTE,
  isPickupOrder,
  getLineUnitPrice,
  getLineName,
  getLinesSubtotal,
  getOrderDeliveryFee,
};
