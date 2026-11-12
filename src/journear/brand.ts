// What this sample shows of Journear Passport's own brand (the product was called Hana ID). Only the parts of the page
// that are Journear Passport itself use it: the session chip in the top bar and Journear's notices (src/journear/). Everything else on the page is the partner's, in the partner's (Sodax)
// style. The packages keep their old names (@hana-id/*), and so do the SDK's symbols (createHana, useHana, …).

/** The names users read. Code identifiers (packages, env names, SDK symbols) keep "hana". */
export const BRAND = Object.freeze({
  /** The company or service, alone (was "Hana"). */
  company: 'Journear',
  /** The product (was "Hana ID"). */
  product: 'Journear Passport',
  /** The users' cross-app wallet page (was "Hana Home"). */
  home: 'Passport Home',
});
