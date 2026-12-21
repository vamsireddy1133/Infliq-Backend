import { db } from '../config';

export const WebhookEventModel = {
  async recordAndApply(params: {
    provider: 'razorpay' | 'stripe';
    eventId: string;
    eventType: string;
    providerOrderId: string | null;
    providerPaymentId?: string | null;
    nextStatus: string | null;
    payload: Record<string, unknown>;
  }) {
    await db.transaction(async (trx) => {
      const order = params.providerOrderId
        ? await trx('payment_orders').where({ provider_order_id: params.providerOrderId }).first()
        : null;

      await trx('payment_events')
        .insert({
          order_id: order?.id || null,
          provider: params.provider,
          event_id: params.eventId,
          event_type: params.eventType,
          payload: JSON.stringify(params.payload),
        })
        .onConflict('event_id')
        .ignore();

      if (order && params.nextStatus) {
        await trx('payment_orders').where({ id: order.id }).update({
          status: params.nextStatus,
          provider_payment_id: params.providerPaymentId || order.provider_payment_id,
          updated_at: trx.fn.now(),
        });
      }
    });
  },
};
