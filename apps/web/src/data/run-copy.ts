import type { LanguageCode } from './types';
import { runCopy as zh } from './zh';
import { runCopy as en } from './en';
export const labels = (language: LanguageCode) => (language === 'zh' ? zh : en);
