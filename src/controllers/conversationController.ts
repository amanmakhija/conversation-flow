import { Request, Response } from 'express';
import conversationService from '../services/conversationService';
import catchAsync from '../utils/catchAsync';

/**
 * POST /api/v1/conversations/start
 */
export const startModule = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId, moduleSlug } = req.validatedBody as { userId: string; moduleSlug: string };
  const data = await conversationService.startModule(userId, moduleSlug);
  res.status(200).json({ status: 'success', data });
});

/**
 * GET /api/v1/conversations/current?userId=xxx
 */
export const getCurrentQuestion = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.validatedQuery as { userId: string };
  const data = await conversationService.getCurrentQuestion(userId);
  res.status(200).json({ status: 'success', data });
});

/**
 * POST /api/v1/conversations/answer
 */
export const answerQuestion = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId, optionKey } = req.validatedBody as { userId: string; optionKey: string };
  const data = await conversationService.answerQuestion(userId, optionKey);
  res.status(200).json({ status: 'success', data });
});

/**
 * GET /api/v1/conversations/deep-link?userId=xxx&moduleSlug=xxx&questionSlug=xxx
 */
export const resolveDeepLink = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId, moduleSlug, questionSlug } = req.validatedQuery as {
    userId: string;
    moduleSlug: string;
    questionSlug: string;
  };
  const data = await conversationService.resolveDeepLink(userId, moduleSlug, questionSlug);
  res.status(200).json({ status: 'success', data });
});

/**
 * POST /api/v1/conversations/back
 */
export const goBack = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.validatedBody as { userId: string };
  const data = await conversationService.goBack(userId);
  res.status(200).json({ status: 'success', data });
});

/**
 * GET /api/v1/conversations/history?userId=xxx&page=1&limit=20
 */
export const getHistory = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { userId, page, limit } = req.validatedQuery as {
    userId: string;
    page: number;
    limit: number;
  };
  const data = await conversationService.getHistory(userId, { page, limit });
  res.status(200).json({ status: 'success', data });
});
