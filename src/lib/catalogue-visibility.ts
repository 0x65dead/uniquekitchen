/**
 * Departments that may be made to order remain visible even without available
 * inventory. Keep this list shared by the web and mobile home feeds.
 */
export const MADE_TO_ORDER_DEPARTMENTS: ReadonlySet<string> = new Set([
  'kitchens-cabinets',
]);
