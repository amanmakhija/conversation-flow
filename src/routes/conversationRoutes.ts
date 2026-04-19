import { Router } from 'express';
import * as conversationController from '../controllers/conversationController';
import { validate } from '../middlewares/validate';
import { answerLimiter } from '../middlewares/rateLimiter';

const router = Router();

// POST /api/v1/conversations/start
router.post('/start', validate('startModule'), conversationController.startModule);

// GET /api/v1/conversations/current?userId=xxx
router.get('/current', validate('userOnly', 'query'), conversationController.getCurrentQuestion);

// POST /api/v1/conversations/answer
router.post('/answer', answerLimiter, validate('answerQuestion'), conversationController.answerQuestion);

// GET /api/v1/conversations/deep-link?userId=xxx&moduleSlug=xxx&questionSlug=xxx
router.get('/deep-link', validate('deepLink', 'query'), conversationController.resolveDeepLink);

// POST /api/v1/conversations/back
router.post('/back', validate('userOnly'), conversationController.goBack);

// GET /api/v1/conversations/history?userId=xxx&page=1&limit=20
router.get('/history', validate('getHistory', 'query'), conversationController.getHistory);

export default router;
