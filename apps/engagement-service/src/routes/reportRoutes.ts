import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicReportRoutes = Router();
publicReportRoutes.post('/', authenticate, mainController.report.createReport);

export const internalReportRoutes = Router();
internalReportRoutes.get('/', internalOnly, mainController.report.listInternal);
internalReportRoutes.patch('/:id', internalOnly, mainController.report.updateStatusInternal);
