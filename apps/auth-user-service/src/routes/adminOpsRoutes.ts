import { Router } from 'express';
import { adminOpsController } from '../controllers/adminOpsController';
import { internalOnly } from '../middlewares';

const router = Router();
router.get('/tickets', internalOnly, adminOpsController.listTickets);
router.patch('/tickets/:id', internalOnly, adminOpsController.updateTicket);
router.get('/deletion-requests', internalOnly, adminOpsController.listDeletionRequests);
router.patch('/deletion-requests/:id', internalOnly, adminOpsController.processDeletionRequest);
router.get('/data-exports', internalOnly, adminOpsController.listExportRequests);
router.patch('/data-exports/:id', internalOnly, adminOpsController.updateExportRequest);

export default router;
