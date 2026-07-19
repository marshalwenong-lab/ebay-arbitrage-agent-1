const nodemailer = require('nodemailer');
const jwt = require('jsonwebtoken');
const config = require('../config');

const transporter = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.port === 465,
  auth: { user: config.smtp.user, pass: config.smtp.pass },
});

function buildDecisionToken(candidateId, decision) {
  return jwt.sign({ candidateId, decision }, config.jwtSecret, { expiresIn: '7d' });
}

async function sendApprovalEmail(candidate) {
  const approveToken = buildDecisionToken(candidate.id, 'approve');
  const declineToken = buildDecisionToken(candidate.id, 'decline');

  const approveUrl = `${config.baseUrl}/decide?token=${approveToken}`;
  const declineUrl = `${config.baseUrl}/decide?token=${declineToken}`;

  const html = `
    <h2>New sourcing candidate found</h2>
    <p><strong>${candidate.title}</strong></p>
    <p>Source: ${candidate.source} | Clearance price: $${candidate.clearancePrice}</p>
    <p>eBay active listings: ${candidate.ebayActiveCount} | Avg eBay price: $${candidate.ebayAvgPrice?.toFixed(2)}</p>
    <p>Estimated profit margin: ${candidate.estProfitPct}%</p>
    ${candidate.productUrl ? `<p><a href="${candidate.productUrl}">View retailer listing</a></p>` : ''}
    <p style="margin-top:20px;">
      <a href="${approveUrl}" style="background:#2e7d32;color:#fff;padding:10px 18px;text-decoration:none;border-radius:4px;margin-right:10px;">Approve &amp; List on eBay</a>
      <a href="${declineUrl}" style="background:#c62828;color:#fff;padding:10px 18px;text-decoration:none;border-radius:4px;">Decline</a>
    </p>
  `;

  await transporter.sendMail({
    from: config.smtp.from,
    to: config.notifyEmail,
    subject: `Approve? ${candidate.title} — ${candidate.estProfitPct}% margin`,
    html,
  });
}

async function sendSaleNotification({ candidate, order }) {
  const html = `
    <h2>Item sold — ship it!</h2>
    <p><strong>${candidate.title}</strong></p>
    <p>Order ID: ${order.orderId}</p>
    <p>Buyer: ${order.buyerUsername || 'N/A'}</p>
    <p>Sale amount: $${order.pricingSummary?.total?.value || 'N/A'}</p>
    <p>Ship-to: ${JSON.stringify(order.fulfillmentStartInstructions?.[0]?.shippingStep?.shipTo || {}, null, 2)}</p>
  `;

  await transporter.sendMail({
    from: config.smtp.from,
    to: config.notifyEmail,
    subject: `SOLD: ${candidate.title}`,
    html,
  });
}

module.exports = { sendApprovalEmail, sendSaleNotification, buildDecisionToken };
