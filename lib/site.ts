// The marketing site's shared facts. The app is the product; the site introduces it.

/** Where people reach us (App Store support URL, roasters, privacy questions). */
export const CONTACT_EMAIL = "bunnlist@zohomail.sa";

export const SITE_URL = "https://bunnlist.com";

/** Where the app can be had, in a sentence (the footer). */
export const AVAILABILITY = "متوفر على App Store وGoogle Play";
/** The App Store listing (also the Smart App Banner id). */
export const APP_STORE_ID = "6826369847";
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;

/** The Google Play listing: where every Android download button ends up. */
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=dev.devmohd.bunnlist";

/** Android before Google Play: the page (now pointing at the store) and the APK older links still download.
 *  The APK is attached as «BunnList.apk» to the latest GitHub release of Dev-Mohd/bunnlist (Vercel doesn't serve
 *  the copy in public/download). NEXT_PUBLIC_ANDROID_APK_URL can point somewhere else. */
export const ANDROID_PAGE = "/android";
export const ANDROID_APK_LOCAL = "/download/BunnList.apk";
export const ANDROID_APK_URL =
  process.env.NEXT_PUBLIC_ANDROID_APK_URL || "https://github.com/Dev-Mohd/bunnlist/releases/latest/download/BunnList.apk";
/** The oldest Android the app runs on (minSdk 26). */
export const ANDROID_MIN = "Android 8";
