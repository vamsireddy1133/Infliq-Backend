import { authController } from './authController';
import { profileController } from './profileController';
import { securityController } from './securityController';
import { settingsController } from './settingsController';

export const mainController = {
  auth: authController,
  profile: profileController,
  security: securityController,
  settings: settingsController,
};
