// Public address of the app. APP_URL overrides it (e.g. a staging host); used for metadata
// (link previews) and for URLs Stripe sends customers back to.
export const DEFAULT_APP_URL = "https://sawwiapp.ai";

export const appUrl = () => (process.env.APP_URL || DEFAULT_APP_URL).replace(/\/$/, "");

/** IndexNow (Bing, Yandex and others) checks this key at /<key>.txt. It is public by design. */
export const INDEXNOW_KEY = "fd422e4670daee90243185c5a92264c3";
