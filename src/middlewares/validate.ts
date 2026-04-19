import Joi from 'joi';
import { Request, Response, NextFunction } from 'express';

// Extend Express Request to carry validated data
declare global {
  namespace Express {
    interface Request {
      validatedBody?: Record<string, unknown>;
      validatedQuery?: Record<string, unknown>;
    }
  }
}

const slugPattern = /^[a-z0-9-_]+$/;

const schemas: Record<string, Joi.ObjectSchema> = {
  startModule: Joi.object({
    userId: Joi.string().trim().min(1).max(128).required(),
    moduleSlug: Joi.string().trim().pattern(slugPattern).required(),
  }),

  answerQuestion: Joi.object({
    userId: Joi.string().trim().min(1).max(128).required(),
    optionKey: Joi.string().trim().min(1).max(64).required(),
  }),

  deepLink: Joi.object({
    userId: Joi.string().trim().min(1).max(128).required(),
    moduleSlug: Joi.string().trim().pattern(slugPattern).required(),
    questionSlug: Joi.string().trim().pattern(slugPattern).required(),
  }),

  userOnly: Joi.object({
    userId: Joi.string().trim().min(1).max(128).required(),
  }),

  getHistory: Joi.object({
    userId: Joi.string().trim().min(1).max(128).required(),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
};

type Source = 'body' | 'query';

export function validate(schemaKey: string, source: Source = 'body') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const data = source === 'query' ? req.query : req.body;
    const { error, value } = schemas[schemaKey].validate(data, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      res.status(400).json({
        status: 'fail',
        code: 'VALIDATION_ERROR',
        errors: error.details.map((d) => ({
          field: d.path.join('.'),
          message: d.message,
        })),
      });
      return;
    }

    if (source === 'query') {
      req.validatedQuery = value as Record<string, unknown>;
    } else {
      req.validatedBody = value as Record<string, unknown>;
    }

    next();
  };
}
