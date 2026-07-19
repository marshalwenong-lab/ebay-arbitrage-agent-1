const axios = require('axios');
const config = require('../config');

const BASE = config.ebay.env === 'sandbox'
  ? 'https://api.sandbox.ebay.com'
  : 'https://api.ebay.com';

let cachedToken = null;
let cachedTokenExpiry = 0;

/**
 * Exchanges the stored user refresh token for a short-lived access token.
 * The refresh token is obtained once via eBay's 3-legged OAuth consent flow
 * (see README) and does not need to be redone each run.
 */
async function getAccessToken() {
  if (cachedToken && Date.now() < cachedTokenExpiry) return cachedToken;

  const creds = Buffer.from(`${config.ebay.clientId}:${config.ebay.clientSecret}`).toString('base64');
  const res = await axios.post(
    `${BASE}/identity/v1/oauth2/token`,
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: config.ebay.userRefreshToken,
      scope: 'https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.fulfillment https://api.ebay.com/oauth/api_scope/sell.marketing https://api.ebay.com/oauth/api_scope/buy.marketplace.insights',
    }),
    { headers: { Authorization: `Basic ${creds}`, 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  cachedToken = res.data.access_token;
  cachedTokenExpiry = Date.now() + (res.data.expires_in - 60) * 1000;
  return cachedToken;
}

async function authHeaders() {
  const token = await getAccessToken();
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

/**
 * Checks eBay demand for a title using the Browse API (active listings as
 * a proxy) since sold-listing history requires Marketplace Insights API
 * access (limited-release, apply via developer.ebay.com).
 * Returns { activeListingCount, avgPrice, minPrice, maxPrice }.
 */
async function checkDemand(title) {
  const headers = await authHeaders();
  const res = await axios.get(`${BASE}/buy/browse/v1/item_summary/search`, {
    headers: { ...headers, 'X-EBAY-C-MARKETPLACE-ID': config.ebay.marketplaceId },
    params: { q: title, limit: 50 },
  });

  const items = res.data?.itemSummaries || [];
  const prices = items.map((i) => parseFloat(i.price?.value)).filter(Boolean);
  const avgPrice = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;

  return {
    activeListingCount: items.length,
    avgPrice,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
  };
}

/**
 * Creates an inventory item + offer + publishes it as a live eBay listing.
 * Requires the seller's fulfillment/payment/return policies and a merchant
 * location key to already exist on the eBay account (set up once in
 * Seller Hub or via the Account API - see README).
 */
async function createListing(candidate) {
  const headers = await authHeaders();
  const sku = `AGT-${candidate.id}`;

  await axios.put(
    `${BASE}/sell/inventory/v1/inventory_item/${sku}`,
    {
      product: {
        title: candidate.title.slice(0, 80),
        description: `${candidate.title}\n\nBrand new, sourced from retail clearance. Ships fast!`,
        imageUrls: candidate.imageUrl ? [candidate.imageUrl] : [],
      },
      condition: 'NEW',
      availability: { shipToLocationAvailability: { quantity: candidate.quantity || 1 } },
    },
    { headers }
  );

  const offerRes = await axios.post(
    `${BASE}/sell/inventory/v1/offer`,
    {
      sku,
      marketplaceId: config.ebay.marketplaceId,
      format: 'FIXED_PRICE',
      pricingSummary: { price: { value: candidate.listPrice.toFixed(2), currency: 'USD' } },
      listingPolicies: {
        fulfillmentPolicyId: config.ebay.fulfillmentPolicyId,
        paymentPolicyId: config.ebay.paymentPolicyId,
        returnPolicyId: config.ebay.returnPolicyId,
      },
      merchantLocationKey: config.ebay.merchantLocationKey,
      categoryId: candidate.categoryId || '99', // fallback category, set per-item ideally
    },
    { headers }
  );

  const offerId = offerRes.data.offerId;
  const publishRes = await axios.post(`${BASE}/sell/inventory/v1/offer/${offerId}/publish`, {}, { headers });

  return { sku, offerId, listingId: publishRes.data.listingId };
}

/**
 * Polls for new orders since a given timestamp (called by the order-check job).
 */
async function getNewOrders(sinceISO) {
  const headers = await authHeaders();
  const res = await axios.get(`${BASE}/sell/fulfillment/v1/order`, {
    headers,
    params: { filter: `creationdate:[${sinceISO}..]`, limit: 50 },
  });
  return res.data?.orders || [];
}

module.exports = { checkDemand, createListing, getNewOrders };
