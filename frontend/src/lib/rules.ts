/**
 * Rule values shown in copy ("2 of 3 allowed"). They match PRODUCT.md D-01 to
 * D-08. The API enforces the live, admin-editable values (R14) and its error
 * messages carry the current numbers, so a changed setting still reads right
 * wherever it matters.
 */
export const RULES = {
  pendingLimit: 3, // D-01
  expiryDays: 7, // D-02
  cooldownDays: 30, // D-03
  defaultCapacity: 2, // D-04
  maxCapacity: 5, // D-04
  ongoingLimit: 2, // D-05
  questionMin: 50, // D-06
  questionMax: 600, // D-06
  feedbackWindowDays: 14, // D-07
  ratingMinCount: 3, // D-07
} as const;
