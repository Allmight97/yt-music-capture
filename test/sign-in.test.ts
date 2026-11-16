import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupFailureOf } from "../src/sign-in";

const hint =
  "Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies";

test("names YouTube's bot check", () => {
  assert.deepEqual(lookupFailureOf(`ERROR: [youtube] abc: Sign in to confirm you’re not a bot. ${hint}`), {
    kind: "sign-in",
    title: "YouTube bot check",
  });
});

test("names an age-restricted video", () => {
  assert.deepEqual(lookupFailureOf(`ERROR: [youtube] abc: Sign in to confirm your age. ${hint}`), {
    kind: "sign-in",
    title: "Age-restricted video",
  });
});

test("any other sign-in request is a generic sign-in", () => {
  assert.deepEqual(lookupFailureOf(`ERROR: [youtube] abc: Private video. Sign in if you've been granted access. ${hint}`), {
    kind: "sign-in",
    title: "YouTube wants a sign-in",
  });
});

test("a blocked cookie file explains Full Disk Access", () => {
  const failure = lookupFailureOf(
    "ERROR: [Errno 1] Operation not permitted: '/Users/me/Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies'",
  );
  assert.equal(failure.kind, "cookies-blocked");
});

test("a hidden Chrome profile is a blocked cookie file", () => {
  const failure = lookupFailureOf(
    'ERROR: could not find chrome cookies database in "/Users/me/Library/Application Support/Google/Chrome"',
  );
  assert.equal(failure.kind, "cookies-blocked");
});

test("other failures pass through unchanged", () => {
  const message = "ERROR: [youtube] abc: Video unavailable";
  assert.deepEqual(lookupFailureOf(message), { kind: "other", message });
});
