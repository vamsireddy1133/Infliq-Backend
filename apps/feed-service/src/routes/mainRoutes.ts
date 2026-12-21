import { Router } from 'express';
import feedRoutes from './feedRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/feed', feedRoutes);

export default mainRoutes;
