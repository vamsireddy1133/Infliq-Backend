import { KAFKA_TOPICS, runKafkaConsumer, type KafkaConsumerHandle } from '@infliq/shared';
import { logger, redis } from '../config';
import { dispatchNotification } from './notificationDispatcher';

export async function startNotificationConsumer(): Promise<KafkaConsumerHandle | null> {
  return runKafkaConsumer({
    clientId: 'chat-notification-service',
    groupId: 'notification-service-group',
    topics: [KAFKA_TOPICS.ENGAGEMENT_EVENTS],
    redis,
    logger,
    onEvent: async (envelope) => {
      const p = envelope.payload as Record<string, unknown>;
      const actorId = p.actorId ? String(p.actorId) : null;
      const recipientId = p.recipientId ? String(p.recipientId) : '';
      if (!recipientId) return;

      switch (envelope.eventType) {
        case 'post.liked':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'like',
            title: 'New Like',
            body: '{actor} liked your post',
            targetType: 'post',
            targetId: p.postId ? String(p.postId) : null,
          });
          break;
        case 'post.commented':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'comment',
            title: 'New Comment',
            body: p.preview ? `{actor} commented: ${String(p.preview).slice(0, 80)}` : '{actor} commented on your post',
            targetType: 'post',
            targetId: p.postId ? String(p.postId) : null,
          });
          break;
        case 'comment.replied':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'reply',
            title: 'New Reply',
            body: p.preview ? `{actor} replied: ${String(p.preview).slice(0, 80)}` : '{actor} replied to your comment',
            targetType: 'post',
            targetId: p.postId ? String(p.postId) : null,
          });
          break;
        case 'user.followed':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'follow',
            title: 'New Follower',
            body: '{actor} started following you',
            targetType: 'user',
            targetId: actorId,
          });
          break;
        case 'follow.requested':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'follow_request',
            title: 'Follow Request',
            body: '{actor} requested to follow you',
            targetType: 'user',
            targetId: actorId,
          });
          break;
        case 'follow.accepted':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'follow_accepted',
            title: 'Request Accepted',
            body: '{actor} accepted your follow request',
            targetType: 'user',
            targetId: actorId,
          });
          break;
        case 'post.shared':
          await dispatchNotification({
            userId: recipientId,
            actorId,
            type: 'share',
            title: 'Shared Post',
            body: '{actor} shared a post with you',
            targetType: 'post',
            targetId: p.postId ? String(p.postId) : null,
          });
          break;
        default:
          break;
      }
    },
  });
}
