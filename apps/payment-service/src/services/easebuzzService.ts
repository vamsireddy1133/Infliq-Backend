import crypto from 'crypto';
import { timingSafeEqualStr } from '@infliq/shared';
import {
  EASEBUZZ_BASE_URL,
  EASEBUZZ_FURL,
  EASEBUZZ_KEY,
  EASEBUZZ_SALT,
  EASEBUZZ_SURL,
  logger,
} from '../config';

export function generateEasebuzzInitiateHash(params: {
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
}): string {
  // Easebuzz SHA-512 hash: key|txnid|amount|productinfo|firstname|email|udf1|...|udf10|salt
  const raw = [
    EASEBUZZ_KEY,
    params.txnid,
    params.amount,
    params.productinfo,
    params.firstname,
    params.email,
    '', '', '', '', '', '', '', '', '', '', // udf1..udf10
    EASEBUZZ_SALT,
  ].join('|');
  return crypto.createHash('sha512').update(raw).digest('hex');
}

export function verifyEasebuzzReverseHash(body: Record<string, unknown>): boolean {
  if (!EASEBUZZ_KEY || !EASEBUZZ_SALT) {
    // Fail closed in production when payment keys are unset
    return process.env.NODE_ENV !== 'production';
  }
  const receivedHash = String(body.hash || '');
  if (!receivedHash) return false;

  // Easebuzz reverse SHA-512 hash:
  // salt|status|udf10|udf9|udf8|udf7|udf6|udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
  const raw = [
    EASEBUZZ_SALT,
    String(body.status || ''),
    String(body.udf10 || ''),
    String(body.udf9 || ''),
    String(body.udf8 || ''),
    String(body.udf7 || ''),
    String(body.udf6 || ''),
    String(body.udf5 || ''),
    String(body.udf4 || ''),
    String(body.udf3 || ''),
    String(body.udf2 || ''),
    String(body.udf1 || ''),
    String(body.email || ''),
    String(body.firstname || ''),
    String(body.productinfo || ''),
    String(body.amount || ''),
    String(body.txnid || ''),
    EASEBUZZ_KEY,
  ].join('|');

  const expected = crypto.createHash('sha512').update(raw).digest('hex');
  return timingSafeEqualStr(expected, receivedHash);
}

export async function initiateEasebuzzPayment(params: {
  txnid: string;
  amountMinor: number;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  surl?: string;
  furl?: string;
}): Promise<{ accessKey: string; paymentUrl: string; live: boolean }> {
  const amount = (params.amountMinor / 100).toFixed(2);

  if (EASEBUZZ_KEY && EASEBUZZ_SALT) {
    const hash = generateEasebuzzInitiateHash({
      txnid: params.txnid,
      amount,
      productinfo: params.productinfo,
      firstname: params.firstname,
      email: params.email,
    });

    const form = new URLSearchParams({
      key: EASEBUZZ_KEY,
      txnid: params.txnid,
      amount,
      productinfo: params.productinfo,
      firstname: params.firstname,
      email: params.email,
      phone: params.phone,
      surl: params.surl || EASEBUZZ_SURL,
      furl: params.furl || EASEBUZZ_FURL,
      hash,
    });

    const res = await fetch(`${EASEBUZZ_BASE_URL}/payment/initiateLink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await res.json()) as { status?: number; data?: string; error_desc?: string };
    if (!res.ok || data.status !== 1 || !data.data) {
      logger.error('Easebuzz initiateLink failed', { status: res.status, data });
      throw new Error(data.error_desc || 'Easebuzz payment initiation failed');
    }

    return {
      accessKey: data.data,
      paymentUrl: `${EASEBUZZ_BASE_URL}/pay/${data.data}`,
      live: true,
    };
  }

  // Dev fallback when EASEBUZZ_KEY / EASEBUZZ_SALT are not yet configured
  const devAccessKey = `eb_dev_${crypto.randomBytes(12).toString('hex')}`;
  return {
    accessKey: devAccessKey,
    paymentUrl: `${EASEBUZZ_BASE_URL}/pay/${devAccessKey}`,
    live: false,
  };
}
