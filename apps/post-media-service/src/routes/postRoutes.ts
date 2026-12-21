import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicPostRoutes = Router();
publicPostRoutes.post('/', authenticate, mainController.post.create);
publicPostRoutes.get('/', mainController.post.list);
publicPostRoutes.get('/:id', mainController.post.getById);
publicPostRoutes.delete('/:id', authenticate, mainController.post.remove);

export const internalPostRoutes = Router();
internalPostRoutes.post('/batch', internalOnly, mainController.post.batchInternal);
internalPostRoutes.post('/by-authors', internalOnly, mainController.post.byAuthorsInternal);
internalPostRoutes.patch('/:id/remove', internalOnly, mainController.post.removeInternal);
