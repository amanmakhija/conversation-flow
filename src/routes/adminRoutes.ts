import { Router } from 'express';
import * as adminController from '../controllers/adminController';

const router = Router();

// In production, protect these with an admin auth middleware.
router.get('/modules', adminController.listModules);
router.post('/modules', adminController.createModule);
router.patch('/modules/:slug/entry', adminController.setModuleEntry);
router.get('/modules/:slug/questions', adminController.listQuestions);
router.post('/questions', adminController.createQuestion);

export default router;
