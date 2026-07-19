const cron = require('node-cron');
const matcher = require('../services/matcher');
const walmartSource = require('../services/walmartSource');
const csvImportSource = require('../services/csvImportSource');

// Runs every 6 hours. Adjust the cron expression as you like:
// https://crontab.guru
function start() {
  const sources = [walmartSource, csvImportSource];

  cron.schedule('0 */6 * * *', () => {
    console.log('[scanJob] Starting scheduled scan...');
    matcher.runScan(sources).catch((err) => console.error('[scanJob] failed:', err));
  });

  // Also run once on startup so you don't have to wait 6 hours to see it work
  matcher.runScan(sources).catch((err) => console.error('[scanJob] initial run failed:', err));
}

module.exports = { start };
