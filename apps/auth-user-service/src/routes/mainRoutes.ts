import { Router } from 'express';
import authRoutes from './authRoutes';
import { publicProfileRoutes, internalProfileRoutes } from './profileRoutes';
import securityRoutes from './securityRoutes';
import settingsRoutes from './settingsRoutes';

const mainRoutes = Router();

mainRoutes.use('/api/auth', authRoutes);
// Mount specific /me/* routes before /:id in publicProfileRoutes
mainRoutes.use('/api/users', securityRoutes);
mainRoutes.use('/api/users', settingsRoutes);
mainRoutes.use('/api/users', publicProfileRoutes);
mainRoutes.use('/internal/users', internalProfileRoutes);

export default mainRoutes;
