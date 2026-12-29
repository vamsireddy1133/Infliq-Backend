import { Router } from 'express';
import { toolsAndSupportController } from '../controllers/toolsAndSupportController';
import { authenticate } from '../middlewares';
import adminOpsRoutes from './adminOpsRoutes';
import authRoutes from './authRoutes';
import { publicProfileRoutes, internalProfileRoutes } from './profileRoutes';
import securityRoutes from './securityRoutes';
import settingsRoutes from './settingsRoutes';

const mainRoutes = Router();

const supportRoutes = Router();
supportRoutes.post('/tickets', authenticate, toolsAndSupportController.createTicket);
supportRoutes.get('/tickets', authenticate, toolsAndSupportController.listTickets);
supportRoutes.get('/tickets/:id', authenticate, toolsAndSupportController.getTicket);

mainRoutes.use('/api/auth', authRoutes);
mainRoutes.use('/api/support', supportRoutes);
// Mount specific /me/* routes before /:id in publicProfileRoutes
mainRoutes.use('/api/users', securityRoutes);
mainRoutes.use('/api/users', settingsRoutes);
mainRoutes.use('/api/users', publicProfileRoutes);
mainRoutes.use('/internal/users', internalProfileRoutes);
mainRoutes.use('/internal/admin-ops', adminOpsRoutes);

export default mainRoutes;
