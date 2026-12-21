import { followController } from './followController';
import { moderationController } from './moderationController';
import { requestAndPrivacyController } from './requestAndPrivacyController';
import { communityController } from './communityController';

export const mainController = {
  follow: followController,
  moderation: moderationController,
  requestAndPrivacy: requestAndPrivacyController,
  community: communityController,
};
