import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AppConfig } from '../../config';

export interface GatewayOrder {
  orderId: string;
}

/**
 * Razorpay. Without keys (development and tests) it runs in test mode: orders are made up
 * locally and signatures use the stub secret, so the whole flow can be exercised without an
 * account. Production refuses online payments until real keys are set.
 */
export class PaymentGateway {
  static readonly STUB_SECRET = 'stub_secret_for_tests';
  readonly testMode: boolean;
  readonly keyId: string;
  private readonly keySecret: string;
  private readonly webhookSecret: string;

  constructor(
    private readonly config: Pick<AppConfig, 'razorpay' | 'isProduction'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    const { keyId, keySecret, webhookSecret } = config.razorpay;
    this.testMode = !keyId || !keySecret;
    this.keyId = keyId ?? 'rzp_test_stub';
    this.keySecret = keySecret ?? PaymentGateway.STUB_SECRET;
    this.webhookSecret = webhookSecret ?? PaymentGateway.STUB_SECRET;
  }

  /** Online payments work with real keys, or in test mode outside production. */
  get enabled(): boolean {
    return !this.testMode || !this.config.isProduction;
  }

  async createOrder(
    amount: number,
    receipt: string,
    notes: Record<string, string>,
  ): Promise<GatewayOrder> {
    if (this.testMode) return { orderId: `order_test_${randomBytes(7).toString('hex')}` };
    const res = await this.fetchImpl('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify({ amount, currency: 'INR', receipt, notes }),
    });
    if (!res.ok) throw new Error(`Razorpay order failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { id: string };
    return { orderId: body.id };
  }

  /** The checkout's handler signature: HMAC-SHA256 of "order_id|payment_id". */
  verifyPayment(orderId: string, paymentId: string, signature: string): boolean {
    return safeEqual(sign(`${orderId}|${paymentId}`, this.keySecret), signature);
  }

  verifyWebhook(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    return safeEqual(sign(rawBody, this.webhookSecret), signature);
  }

  /** For tests and the test-mode checkout. */
  signForTest(orderId: string, paymentId: string): string {
    if (!this.testMode) throw new Error('Only in test mode');
    return sign(`${orderId}|${paymentId}`, this.keySecret);
  }
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
