import { MAX_CHOICES, MIN_CHOICES } from "./choice-letters";

// Limits shared by the Canvas importer (browser) and its server action.
// They mirror the database checks on questions and choices.
export const LIMITS = {
  zipBytes: 100 * 1024 * 1024,
  xmlBytes: 20 * 1024 * 1024,
  prompt: 5000,
  choice: 1000,
  explanation: 5000,
  minChoices: MIN_CHOICES,
  maxChoices: MAX_CHOICES,
} as const;

/** Questions per server request; larger imports are sent in batches. */
export const IMPORT_BATCH_SIZE = 25;
