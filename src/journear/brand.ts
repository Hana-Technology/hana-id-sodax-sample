// What this sample shows of Journear Passport's own brand (the product was called Hana ID). Only the parts of the page
// that are Journear Passport itself use it: the sign-in entry and its "Secured by" footer, the session chip in the top
// bar, and Journear's notices (src/journear/). Everything else on the page is the partner's, in the partner's (Sodax)
// style. The packages keep their old names (@hana-id/*), and so do the SDK's symbols (createHana, useHana, …).

/** The names users read. Code identifiers (packages, env names, SDK symbols) keep "hana". */
export const BRAND = Object.freeze({
  /** The company or service, alone (was "Hana"). */
  company: 'Journear',
  /** The product (was "Hana ID"). */
  product: 'Journear Passport',
  /** The users' cross-app wallet page (was "Hana Home"). */
  home: 'Passport Home',
  /** The brand's one appearance inside a host app. */
  badge: 'Secured by Journear Passport',
});

/**
 * The Journear mark's geometry (Journear Passport design system v0.5, logo/journear-mark.svg): a rounded frame in the
 * brand colour, a chevron and its tail in the accent. Never recoloured, no gradient, no shadow, at least 20 px wide.
 */
export const MARK_VIEWBOX = '0 0 106 100';
export const MARK_FRAME = Object.freeze({ x: 8, y: 8, width: 84, height: 84, rx: 18, strokeWidth: 10 });
export const MARK_CHEVRON = Object.freeze({ paths: Object.freeze(['M38 30 L62 50 L38 70', 'M62 50 L100 50'] as const), strokeWidth: 12 });
/** The smallest the mark may be drawn, in CSS pixels of height (the rule is 20 px wide; the mark is 1.06 wide per 1 high). */
export const MARK_MIN_SIZE = 20;
