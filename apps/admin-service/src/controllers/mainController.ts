import { adminAuthController } from './adminAuthController';
import { moderationController } from './moderationController';

export const mainController = {
  auth: adminAuthController,
  moderation: moderationController,
};
