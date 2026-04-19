import { Types } from 'mongoose';

// ─── Error Codes ───────────────────────────────────────────────────────────

export enum ErrorCode {
  USER_NOT_FOUND = 'USER_NOT_FOUND',
  MODULE_NOT_FOUND = 'MODULE_NOT_FOUND',
  QUESTION_NOT_FOUND = 'QUESTION_NOT_FOUND',
  INVALID_OPTION = 'INVALID_OPTION',
  BROKEN_REFERENCE = 'BROKEN_REFERENCE',
  NO_ACTIVE_SESSION = 'NO_ACTIVE_SESSION',
  STALE_DEEP_LINK = 'STALE_DEEP_LINK',
  FLOW_TERMINAL = 'FLOW_TERMINAL',
  NO_HISTORY = 'NO_HISTORY',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  DUPLICATE_KEY = 'DUPLICATE_KEY',
  INVALID_ID = 'INVALID_ID',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

// ─── Serialised API shapes (what controllers return to clients) ────────────

export interface SerializedOption {
  key: string;
  label: string;
}

export interface SerializedQuestion {
  id: Types.ObjectId;
  slug: string;
  moduleSlug: string;
  text: string;
  isCheckpoint: boolean;
  options: SerializedOption[];
}

export interface StartModuleResponse {
  message: string;
  currentQuestion: SerializedQuestion;
  moduleContext: Record<string, unknown>;
}

export interface CurrentQuestionResponse {
  currentQuestion: SerializedQuestion;
  moduleContext: Record<string, unknown>;
}

export interface AnswerQuestionResponse {
  message: string;
  isTerminal: boolean;
  nextQuestion: SerializedQuestion | null;
  contextWasReset: boolean;
  moduleContext?: Record<string, unknown>;
}

export interface DeepLinkResponse {
  question: SerializedQuestion;
  isDeepLinkValid: boolean;
  warning?: string;
  fallbackReason?: string;
}

export interface GoBackResponse {
  message: string;
  currentQuestion: SerializedQuestion;
  moduleContext: Record<string, unknown>;
}

export interface HistoryEntry {
  sequence: number;
  moduleSlug: string;
  questionSlug: string;
  questionText: string;
  selectedOptionKey: string;
  selectedOptionLabel: string;
  wasCheckpoint: boolean;
  wasModuleSwitch: boolean;
  answeredAt: Date;
}

export interface PaginatedHistory {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  entries: HistoryEntry[];
}

// ─── Flow Engine internal result types ─────────────────────────────────────

export interface FlowEngineStartResult {
  state: import('../models/UserState').IUserStateDocument;
  module: import('../models/Module').IModuleDocument;
  question: import('../models/Question').IQuestionDocument;
}

export interface FlowEngineAnswerResult {
  state: import('../models/UserState').IUserStateDocument;
  nextQuestion: import('../models/Question').IQuestionDocument | null;
  isTerminal: boolean;
  isModuleSwitch?: boolean;
  contextWasReset: boolean;
}

export interface FlowEngineGoBackResult {
  state: import('../models/UserState').IUserStateDocument;
  question: import('../models/Question').IQuestionDocument;
}

export interface FlowEngineDeepLinkResult {
  question: import('../models/Question').IQuestionDocument;
  isDeepLinkValid: boolean;
  fallback: boolean;
  fallbackReason?: string;
}

// ─── Request body / query shapes ───────────────────────────────────────────

export interface StartModuleBody {
  userId: string;
  moduleSlug: string;
}

export interface AnswerQuestionBody {
  userId: string;
  optionKey: string;
}

export interface GoBackBody {
  userId: string;
}

export interface DeepLinkQuery {
  userId: string;
  moduleSlug: string;
  questionSlug: string;
}

export interface GetCurrentQuery {
  userId: string;
}

export interface GetHistoryQuery {
  userId: string;
  page: number;
  limit: number;
}
