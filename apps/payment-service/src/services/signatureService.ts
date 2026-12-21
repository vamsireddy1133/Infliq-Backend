import crypto from 'crypto';
import { HttpError } from '@infliq/shared';
import { RAZORPAY_WEBHOOK_SECRET, STRIPE_WEBHOOK_SECRET } from '../config';

export function verifyRazorpaySignature(rawBody: Buffer, signatureHeader: string): void {
  if (!RAZORPAY_WEBHOOK_SECRET) return;
  const expected = crypto.createHmac('sha256', RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
  if (!signatureHeader || signatureHeader !== expected) {
    throw new HttpError(401, 'Invalid Razorpay signature', 'INVALID_SIGNATURE');
  }
}

export function verifyStripeSignature(signatureHeader: string): void {
  if (STRIPE_WEBHOOK_SECRET && !signatureHeader) {
    throw new HttpError(401, 'Missing Stripe signature', 'INVALID_SIGNATURE');
  }
}
