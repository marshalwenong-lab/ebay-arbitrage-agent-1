const { v4: uuidv4 } = require('uuid');
const config = require('../config');
const ebayApi = require('./ebayApi');
const db = require('../db');
const mailer = require('./mailer');

const EBAY_FEE_PCT = 0.13; // approx final value fee, adjust per category
const EST_SHIPPING = 8; // flat estimate, tune per item/category

async function evaluateItem(item) {
  const demand = await ebayApi.checkDemand(item.title);

  if (demand.activeListingCount < config.minSoldCount) return null;

  const listPrice = demand.avgPrice || item.msrp || item.clearancePrice * 1.6;
  const netRevenue = listPrice * (1 - EBAY_FEE_PCT) - EST_SHIPPING;
  const profit = netRevenue - item.clearancePrice;
  const profitPct = item.clearancePrice > 0 ? (profit / item.clearancePrice) * 100 : 0;

  if (profitPct < config.minProfitMarginPct) return null;

  const candidate = {
    id: uuidv4(),
    source: item.source,
    sku: item.sku,
    title: item.title,
    clearancePrice: item.clearancePrice,
    listPrice: Number(listPrice.toFixed(2)),
    ebayActiveCount: demand.activeListingCount,
    ebayAvgPrice: demand.avgPrice,
    estProfitPct: Math.round(profitPct),
    productUrl: item.productUrl || null,
    imageUrl: item.imageUrl || null,
    status: 'pending_approval',
    createdAt: new Date().toISOString(),
    listingId: null,
  };

  return candidate;
}

/**
 * Runs the full scan: pulls items from all sources, evaluates demand/profit,
 * saves qualifying candidates, and emails you for approval.
 */
async function runScan(sources) {
  const allItems = [];
  for (const source of sources) {
    const items = await source.fetchClearanceItems();
    allItems.push(...items);
  }

  console.log(`[matcher] Pulled ${allItems.length} clearance items to evaluate.`);

  for (const item of allItems) {
    if (!item.title || !item.clearancePrice) continue;

    // Skip if we've already got a candidate for this sku/source
    const exists = db.get('candidates').find({ sku: item.sku, source: item.source }).value();
    if (exists) continue;

    try {
      const candidate = await evaluateItem(item);
      if (!candidate) continue;

      db.get('candidates').push(candidate).write();
      await mailer.sendApprovalEmail(candidate);
      console.log(`[matcher] Candidate found & emailed: ${candidate.title}`);
    } catch (err) {
      console.error(`[matcher] Error evaluating "${item.title}":`, err.message);
    }
  }
}

module.exports = { runScan, evaluateItem };
