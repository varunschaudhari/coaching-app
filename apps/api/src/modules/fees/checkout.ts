import { formatRupees, isAllowedReturnUrl } from '@coaching/types';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { badRequest, forbidden } from '../../http';
import type { FeesService } from './service';

/**
 * A checkout page served by the API, so the apps can take payments in the phone's browser
 * without a native Razorpay module. The app opens the page, Razorpay posts the result back to
 * it, and the page sends the phone back to the app's own link with the outcome.
 */

const orderParam = z.object({ orderId: z.string().min(1).max(64) });
const linkQuery = z.object({ r: z.string().max(200), sig: z.string().regex(/^[a-f0-9]{64}$/) });

function linkSignature(secret: string, orderId: string, returnUrl: string) {
  return createHmac('sha256', secret).update(`checkout|${orderId}|${returnUrl}`).digest('hex');
}

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The page link for an order; only the API can make one, so nobody can point it elsewhere. */
export function checkoutUrl(s: Services, orderId: string, returnUrl: string) {
  const sig = linkSignature(s.config.authSecret, orderId, returnUrl);
  const q = new URLSearchParams({ r: returnUrl, sig });
  return `${s.config.publicApiUrl}/pay/${encodeURIComponent(orderId)}?${q}`;
}

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** JSON that is safe inside a <script> block. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

function back(returnUrl: string, params: Record<string, string>) {
  const sep = returnUrl.includes('?') ? '&' : '?';
  return `${returnUrl}${sep}${new URLSearchParams(params)}`;
}

function page(reply: FastifyReply, nonce: string, title: string, body: string) {
  return reply
    .header('content-type', 'text/html; charset=utf-8')
    .header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer')
    .header('x-frame-options', 'DENY')
    .header(
      'content-security-policy',
      [
        "default-src 'none'",
        `script-src 'nonce-${nonce}' https://checkout.razorpay.com`,
        "style-src 'unsafe-inline'",
        'frame-src https://api.razorpay.com https://checkout.razorpay.com',
        'connect-src https://api.razorpay.com https://lumberjack.razorpay.com',
        "img-src 'self' data: https:",
        "form-action 'self' https://api.razorpay.com",
      ].join('; '),
    ).send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f1f5f9;color:#0f172a;padding:24px}
  .card{background:#fff;border-radius:20px;box-shadow:0 10px 40px rgba(15,23,42,.08);padding:28px;max-width:380px;width:100%;text-align:center}
  .muted{color:#64748b;font-size:14px;margin:4px 0}
  .amount{font-size:36px;font-weight:700;margin:16px 0 4px;letter-spacing:-.02em}
  .tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600;margin-top:12px}
  button,a.btn{display:block;width:100%;border:0;border-radius:12px;padding:14px;font-size:16px;font-weight:600;margin-top:12px;cursor:pointer;text-decoration:none}
  .primary{background:#4f46e5;color:#fff}
  .ghost{background:#f1f5f9;color:#334155}
</style>
</head>
<body><main class="card">${body}</main></body>
</html>`);
}

export function registerCheckoutRoutes(app: FastifyInstance, s: Services, fees: FeesService) {
  function check(orderId: string, q: z.infer<typeof linkQuery>) {
    if (!isAllowedReturnUrl(q.r, s.config.isProduction))
      badRequest('This return link is not allowed.');
    if (!same(linkSignature(s.config.authSecret, orderId, q.r), q.sig)) forbidden();
  }

  app.get('/pay/:orderId', async (request, reply) => {
    const { orderId } = parseOrThrow(orderParam, request.params);
    const q = parseOrThrow(linkQuery, request.query);
    check(orderId, q);
    const info = await fees.checkoutInfo(orderId);
    const nonce = randomBytes(16).toString('base64');
    const cancel = back(q.r, { status: 'cancelled' });
    const callback = `/pay/${encodeURIComponent(orderId)}/callback?${new URLSearchParams(q)}`;

    if (info.status !== 'pending') {
      return page(
        reply,
        nonce,
        'Payment',
        `<h1>${info.status === 'success' ? 'Already paid' : 'This payment link has closed'}</h1>
<p class="muted">${esc(info.title)}</p>
<a class="btn primary" href="${esc(back(q.r, { status: info.status === 'success' ? 'paid' : 'failed' }))}">Back to the app</a>`,
      );
    }

    const summary = `<p class="muted">${esc(info.institute)}</p>
<div class="amount">${esc(formatRupees(info.amount))}</div>
<p class="muted">${esc(info.title)}</p>`;

    if (info.testMode) {
      return page(
        reply,
        nonce,
        'Pay (test mode)',
        `${summary}
<span class="tag">Test mode: no money moves</span>
<form method="post" action="${esc(callback)}">
  <input type="hidden" name="test" value="1">
  <button class="primary" type="submit">Pay ${esc(formatRupees(info.amount))}</button>
</form>
<a class="btn ghost" href="${esc(cancel)}">Cancel</a>`,
      );
    }

    const options = {
      key: info.keyId,
      order_id: orderId,
      amount: info.amount,
      currency: 'INR',
      name: info.institute,
      description: info.title,
      prefill: info.prefill,
      callback_url: `${s.config.publicApiUrl}${callback}`,
      redirect: true,
      theme: { color: '#4f46e5' },
    };
    return page(
      reply,
      nonce,
      'Pay',
      `${summary}
<button class="primary" id="pay">Pay ${esc(formatRupees(info.amount))}</button>
<a class="btn ghost" href="${esc(cancel)}">Cancel</a>
<script src="https://checkout.razorpay.com/v1/checkout.js" nonce="${nonce}"></script>
<script nonce="${nonce}">
  var options = ${scriptJson(options)};
  options.modal = { ondismiss: function () {} };
  var rzp = new Razorpay(options);
  document.getElementById('pay').addEventListener('click', function () { rzp.open(); });
  rzp.open();
</script>`,
    );
  });

  // Razorpay posts the result as a form, so this lives in its own plugin with a form parser.
  app.register(async (hook) => {
    hook.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 16_384 },
      (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );

    hook.post('/pay/:orderId/callback', async (request, reply) => {
      const { orderId } = parseOrThrow(orderParam, request.params);
      const q = parseOrThrow(linkQuery, request.query);
      check(orderId, q);
      const form = (request.body ?? {}) as Record<string, string>;
      let paymentId = form.razorpay_payment_id ?? '';
      let signature = form.razorpay_signature ?? '';

      if (form.test === '1') {
        if (!fees.gateway.testMode || s.config.isProduction) forbidden();
        paymentId = `pay_test_${randomBytes(7).toString('hex')}`;
        signature = fees.gateway.signForTest(orderId, paymentId);
      }
      if (
        !paymentId ||
        !signature ||
        (form.razorpay_order_id && form.razorpay_order_id !== orderId)
      ) {
        return reply.redirect(back(q.r, { status: 'failed' }), 303);
      }
      if (!fees.gateway.verifyPayment(orderId, paymentId, signature)) {
        return reply.redirect(back(q.r, { status: 'failed' }), 303);
      }
      const { payerId } = await fees.checkoutInfo(orderId);
      const out = await fees.completeOnline(orderId, paymentId);
      if (!out.already) {
        const payment = await fees.getPayment(out.paymentId);
        await s.audit.log({
          actorId: payerId,
          ip: request.ip,
          action: 'payment.online',
          entity: 'student',
          entityId: payment.studentId,
          summary: `${formatRupees(payment.amount)} paid online, receipt ${payment.receiptNo}`,
          data: { paymentId: payment.id },
        });
        await fees.notifyPaid(payment.id);
      }
      return reply.redirect(
        back(q.r, { status: 'paid', receiptId: String(out.receiptId ?? '') }),
        303,
      );
    });
  });
}
