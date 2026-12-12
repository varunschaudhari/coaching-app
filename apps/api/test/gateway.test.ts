import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PaymentGateway } from '../src/modules/fees/gateway';
import { financialYear } from '../src/modules/fees/service';

const live = { keyId: 'rzp_test_abc', keySecret: 'secret_1', webhookSecret: 'hook_1' };

describe('payment gateway', () => {
  it('runs in test mode without keys, but never in production', () => {
    const dev = new PaymentGateway({ razorpay: {}, isProduction: false });
    expect(dev.testMode).toBe(true);
    expect(dev.enabled).toBe(true);
    const prod = new PaymentGateway({ razorpay: {}, isProduction: true });
    expect(prod.enabled).toBe(false);
    expect(new PaymentGateway({ razorpay: live, isProduction: true }).enabled).toBe(true);
  });

  it('creates orders through Razorpay with basic auth when keys are set', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ id: 'order_123' }), { status: 200 }),
    );
    const g = new PaymentGateway({ razorpay: live, isProduction: false }, fetchImpl as never);
    await expect(g.createOrder(150_000, 'pay-1', { paymentId: '1' })).resolves.toEqual({
      orderId: 'order_123',
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect((init.headers as Record<string, string>).authorization).toBe(
      `Basic ${Buffer.from('rzp_test_abc:secret_1').toString('base64')}`,
    );
    expect(JSON.parse(String(init.body))).toMatchObject({ amount: 150_000, currency: 'INR' });
  });

  it('reports a failed order', async () => {
    const fetchImpl = vi.fn(async () => new Response('bad', { status: 401 }));
    const g = new PaymentGateway({ razorpay: live, isProduction: false }, fetchImpl as never);
    await expect(g.createOrder(100, 'x', {})).rejects.toThrow(/401/);
  });

  it('checks checkout and webhook signatures', () => {
    const g = new PaymentGateway({ razorpay: live, isProduction: false });
    const sig = createHmac('sha256', 'secret_1').update('order_1|pay_1').digest('hex');
    expect(g.verifyPayment('order_1', 'pay_1', sig)).toBe(true);
    expect(g.verifyPayment('order_1', 'pay_2', sig)).toBe(false);
    expect(g.verifyPayment('order_1', 'pay_1', 'short')).toBe(false);
    const body = '{"event":"payment.captured"}';
    const hook = createHmac('sha256', 'hook_1').update(body).digest('hex');
    expect(g.verifyWebhook(body, hook)).toBe(true);
    expect(g.verifyWebhook(body + ' ', hook)).toBe(false);
    expect(g.verifyWebhook(body, undefined)).toBe(false);
    expect(() => g.signForTest('a', 'b')).toThrow();
  });
});

describe('financial year', () => {
  it('runs April to March', () => {
    expect(financialYear('2026-12-12')).toBe('2026-27');
    expect(financialYear('2027-03-31')).toBe('2026-27');
    expect(financialYear('2027-04-01')).toBe('2027-28');
    expect(financialYear('2099-06-01')).toBe('2099-00');
  });
});
