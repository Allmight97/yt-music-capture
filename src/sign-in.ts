export type SignInBrowser = "none" | "chrome" | "safari" | "brave" | "firefox";

export type LookupFailure =
  | { kind: "sign-in"; title: string }
  | { kind: "cookies-blocked"; message: string }
  | { kind: "other"; message: string };

const BROWSER_NAMES: Record<Exclude<SignInBrowser, "none">, string> = {
  chrome: "Chrome",
  safari: "Safari",
  brave: "Brave",
  firefox: "Firefox",
};

export const browserName = (browser: Exclude<SignInBrowser, "none">) => BROWSER_NAMES[browser];

export function lookupFailureOf(message: string): LookupFailure {
  if (/Operation not permitted: .*Cookies|could not find \w+ cookies database/i.test(message)) {
    return {
      kind: "cookies-blocked",
      message:
        "macOS blocked TinyCast from reading the browser's cookies. Give TinyCast Full Disk Access (System Settings → Privacy & Security), or set Sign-in Browser to None.",
    };
  }
  if (!message.includes("--cookies-from-browser")) return { kind: "other", message };
  if (/not a bot/i.test(message)) return { kind: "sign-in", title: "YouTube bot check" };
  if (/confirm your age/i.test(message)) return { kind: "sign-in", title: "Age-restricted video" };
  return { kind: "sign-in", title: "YouTube wants a sign-in" };
}

export const signInQuestion = (browser: Exclude<SignInBrowser, "none">) =>
  `Retry once with your ${browserName(browser)} sign-in?\n` +
  "Risk: YouTube ties this download to your Google account. yt-dlp warns this can get an account banned.";
