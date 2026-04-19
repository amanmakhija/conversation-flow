import { Request, Response } from 'express';
import Module from '../models/Module';
import Question from '../models/Question';
import catchAsync from '../utils/catchAsync';
import AppError from '../utils/AppError';
import { ErrorCode } from '../types';

/**
 * GET /api/v1/admin/modules
 */
export const listModules = catchAsync(async (_req: Request, res: Response): Promise<void> => {
  const modules = await Module.find().lean();
  res.status(200).json({ status: 'success', data: modules });
});

/**
 * POST /api/v1/admin/modules
 */
export const createModule = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { slug, name, description } = req.body as {
    slug?: string;
    name?: string;
    description?: string;
  };

  if (!slug || !name) {
    throw new AppError('slug and name are required.', 400, ErrorCode.VALIDATION_ERROR);
  }

  const mod = await Module.create({ slug, name, description });
  res.status(201).json({ status: 'success', data: mod });
});

/**
 * PATCH /api/v1/admin/modules/:slug/entry
 */
export const setModuleEntry = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { slug } = req.params;
  const { questionSlug } = req.body as { questionSlug?: string };

  const mod = await Module.findOne({ slug });
  if (!mod) {
    throw new AppError(`Module "${slug}" not found.`, 404, ErrorCode.MODULE_NOT_FOUND);
  }

  const question = await Question.findOne({ moduleId: mod._id, slug: questionSlug });
  if (!question) {
    throw new AppError(
      `Question "${questionSlug}" not found in module "${slug}".`,
      404,
      ErrorCode.QUESTION_NOT_FOUND
    );
  }

  mod.entryQuestionId = question._id as typeof mod.entryQuestionId;
  await mod.save();

  res.status(200).json({ status: 'success', data: mod });
});

/**
 * GET /api/v1/admin/modules/:slug/questions
 */
export const listQuestions = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { slug } = req.params;
  const mod = await Module.findOne({ slug });
  if (!mod) {
    throw new AppError(`Module "${slug}" not found.`, 404, ErrorCode.MODULE_NOT_FOUND);
  }
  const questions = await Question.find({ moduleId: mod._id }).lean();
  res.status(200).json({ status: 'success', data: questions });
});

/**
 * POST /api/v1/admin/questions
 */
export const createQuestion = catchAsync(async (req: Request, res: Response): Promise<void> => {
  const { moduleSlug, slug, text, options, isCheckpoint } = req.body as {
    moduleSlug?: string;
    slug?: string;
    text?: string;
    options?: unknown[];
    isCheckpoint?: boolean;
  };

  const mod = await Module.findOne({ slug: moduleSlug, isActive: true });
  if (!mod) {
    throw new AppError(`Module "${moduleSlug}" not found.`, 404, ErrorCode.MODULE_NOT_FOUND);
  }

  const question = await Question.create({
    moduleId: mod._id,
    slug,
    text,
    options: options ?? [],
    isCheckpoint: isCheckpoint ?? false,
  });

  res.status(201).json({ status: 'success', data: question });
});
