const cron = require('node-cron');
const ebayApi = require('../services/ebayApi');
const mailer = require('../services/mailer');
const db = require('../db');

let lastCheckedISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

async function checkOrders() {
  try {
    const orders = await ebayApi.getNewOrders(lastCheckedISO);
    lastCheckedISO = new Date().toISOString();

    for (const order of orders) {
      const alreadyNotified = db.get('sales').find({ orderId: order.orderId }).value();
      if (alreadyNotified) continue;

      // Match order line items back to our candidates via SKU
      const sku = order.lineItems?.[0]?.sku;
      const candidate = db.get('candidates').find({ sku }).value();
      if (!candidate) continue;

      await mailer.sendSaleNotification({ candidate, order });
      db.get('sales')
        .push({
          id: order.orderId,
          orderId: order.orderId,
          candidateId: candidate.id,
          amount: order.pricingSummary?.total?.value,
          notifiedAt: new Date().toISOString(),
        })
        .write();

      db.get('candidates').find({ id: candidate.id }).assign({ status: 'sold' }).write();
      console.log(`[orderCheckJob] Sale notified for ${candidate.title}`);
    }
  } catch (err) {
    console.error('[orderCheckJob] failed:', err.response?.data || err.message);
  }
}

function start() {
  // Check every 15 minutes
  cron.schedule('*/15 * * * *', checkOrders);
  checkOrders();
}

module.exports = { start };
