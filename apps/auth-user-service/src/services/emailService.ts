import nodemailer, { type Transporter } from 'nodemailer';
import { logger } from '../config';
import type { OtpPurpose } from './otpService';

let transporter: Transporter | null = null;

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
}

function getTransporter(): Transporter | null {
  if (!isSmtpConfigured()) return null;
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.replace(/\s+/g, '');

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

const PURPOSE_COPY: Record<OtpPurpose, { subject: string; heading: string; intro: string }> = {
  register: {
    subject: 'Your INFLIQ Verification Code',
    heading: 'Verify your email address',
    intro: 'Use the 6-digit verification code below to complete your INFLIQ registration:',
  },
  reset_password: {
    subject: 'INFLIQ Password Reset Code',
    heading: 'Reset your password',
    intro: 'Use the 6-digit code below to reset your INFLIQ account password:',
  },
  login: {
    subject: 'Your INFLIQ Login Code',
    heading: 'Sign in to INFLIQ',
    intro: 'Use the 6-digit verification code below to finish signing in:',
  },
  verify_contact: {
    subject: 'Confirm your email on INFLIQ',
    heading: 'Confirm your email',
    intro: 'Use the 6-digit code below to verify your contact email on INFLIQ:',
  },
};

export async function sendOtpEmail(to: string, purpose: OtpPurpose, code: string): Promise<boolean> {
  const tx = getTransporter();
  if (!tx) {
    logger.warn('SMTP not configured; skipping email delivery', { to, purpose });
    return false;
  }

  const copy = PURPOSE_COPY[purpose] || PURPOSE_COPY.register;
  const from = process.env.EMAIL_FROM?.trim() || `INFLIQ <${process.env.SMTP_USER!.trim()}>`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 20px;">
        <span style="display: inline-block; padding: 8px 18px; border-radius: 999px; background: linear-gradient(135deg, #13197D, #5F03FF); color: #ffffff; font-weight: 700; font-size: 16px; letter-spacing: 1px;">INFLIQ</span>
      </div>
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 20px;">${copy.heading}</h2>
      <p style="margin: 0 0 22px; color: #4b5563; font-size: 15px; line-height: 1.5;">${copy.intro}</p>
      <div style="background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 22px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #5F03FF;">${code}</span>
      </div>
      <p style="margin: 0; color: #6b7280; font-size: 13px; line-height: 1.5;">
        This code expires in <strong>5 minutes</strong>. If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  await tx.sendMail({
    from,
    to,
    subject: copy.subject,
    text: `${copy.intro}\n\n${code}\n\nThis code expires in 5 minutes.`,
    html,
  });

  logger.info('OTP email sent via SMTP', { to, purpose });
  return true;
}

export async function sendSecurityAlertEmail(to: string, subject: string, bodyText: string): Promise<boolean> {
  const tx = getTransporter();
  if (!tx) {
    logger.info('SMTP not configured; skipping security alert email', { to, subject });
    return false;
  }

  const from = process.env.EMAIL_FROM?.trim() || `INFLIQ Security <${process.env.SMTP_USER!.trim()}>`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 18px;">
        <span style="display: inline-block; padding: 8px 18px; border-radius: 999px; background: linear-gradient(135deg, #13197D, #5F03FF); color: #ffffff; font-weight: 700; font-size: 16px; letter-spacing: 1px;">INFLIQ</span>
      </div>
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 18px;">${subject}</h2>
      <p style="margin: 0 0 16px; color: #4b5563; font-size: 14px; line-height: 1.6;">${bodyText}</p>
      <p style="margin: 0; color: #6b7280; font-size: 12px;">If you did not make this change, reset your password immediately and review your active sessions.</p>
    </div>
  `;

  await tx.sendMail({ from, to, subject, text: bodyText, html });
  logger.info('Security alert email sent via SMTP', { to, subject });
  return true;
}
