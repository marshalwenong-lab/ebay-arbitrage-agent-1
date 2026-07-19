const fs = require('fs');
const path = require('path');
const config = require('../config');

/**
 * Costco and Sam's Club do not publish a public clearance/price API, and
 * both explicitly prohibit automated scraping in their Terms of Use.
 * Rather than scrape them (which risks IP bans and ToS violations), this
 * source watches a folder for CSV files and imports whatever's dropped in.
 *
 * You can populate that folder from:
 *   - Manual entry (you or a VA export deals into a CSV weekly)
 *   - A compliant third-party clearance-alert/data service that offers
 *     a legitimate export or API (several exist commercially - check
 *     their terms before subscribing)
 *   - Costco/Sam's Club member apps' own "save to list/export" features,
 *     where available
 *
 * Expected CSV columns: source,sku,title,clearance_price,msrp,product_url,image_url
 */
function fetchClearanceItems() {
  const dir = path.resolve(config.clearanceCsvWatchDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    return [];
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.csv'));
  const items = [];

  for (const file of files) {
    const full = path.join(dir, file);
    const lines = fs.readFileSync(full, 'utf8').split('\n').filter(Boolean);
    const [header, ...rows] = lines;
    const cols = header.split(',').map((c) => c.trim());

    for (const row of rows) {
      const vals = row.split(',');
      const record = {};
      cols.forEach((c, i) => (record[c] = (vals[i] || '').trim()));
      items.push({
        source: record.source || 'costco/samsclub',
        sku: record.sku,
        title: record.title,
        clearancePrice: parseFloat(record.clearance_price),
        msrp: parseFloat(record.msrp) || null,
        productUrl: record.product_url || null,
        imageUrl: record.image_url || null,
      });
    }

    // Archive processed file so it's not re-imported
    fs.renameSync(full, path.join(dir, `processed_${Date.now()}_${file}`));
  }

  return items;
}

module.exports = { fetchClearanceItems };
