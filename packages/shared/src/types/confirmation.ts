/** 确认记录的存储形状。 */

import type { TCaliberAnchor, TCaliberStatus, TCaliberWorth } from '../constants/confirmation.js';

export interface ICaliberConfirmation {
  id: string;
  ontologyId: string;
  unitId: string;
  anchor: TCaliberAnchor;
  statement: string;
  impact: string;
  fingerprint: string;
  status: TCaliberStatus;
  worth: TCaliberWorth;
  userQuote?: string;
  confirmedAt?: Date | null;
  sourceSession?: string | null;
  revision: number;
  orphanedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
