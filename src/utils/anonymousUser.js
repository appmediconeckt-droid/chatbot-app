export const ANONYMOUS_USER_NAME = "Anonymous User";

const SAFE_GENERATED_AVATAR_HOSTS = [
  "api.dicebear.com",
  "randomuser.me",
  "xsgames.co",
  "images.generated.photos",
  "ui-avatars.com",
];

const readNested = (source, path) =>
  path.reduce(
    (value, key) => (value && value[key] !== undefined ? value[key] : undefined),
    source,
  );

const readFirst = (source, paths) => {
  for (const path of paths) {
    const value = readNested(source, path);
    if (typeof value === "string" && value.trim()) return value.trim();
    if (value === true) return true;
  }
  return "";
};

// Avatars picked without a background (or with white) rendered as a bare
// cartoon on a white card, while others carry DiceBear's soft-blue circle.
// Give every DiceBear avatar that same circle and full-size figure so they
// all look alike.
const DICEBEAR_BG = "b6e3f4";
const withDicebearBackground = (url) => {
  const bg = /[?&]backgroundColor(?:%5B%5D|\[\])?=([^&]*)/i.exec(url);
  const value = bg ? decodeURIComponent(bg[1]).toLowerCase() : "";
  let next = url;
  if (!value || value === "ffffff" || value === "transparent") {
    next = next.replace(/([?&])backgroundColor(?:%5B%5D|\[\])?=[^&]*&?/gi, "$1").replace(/[?&]$/, "");
    next += `${next.includes("?") ? "&" : "?"}backgroundColor=${DICEBEAR_BG}`;
  }
  if (!/[?&]radius=/i.test(next)) next += "&radius=50";
  // Some pickers saved scale=85 (+ translate) — the figure then stopped short
  // of the circle's bottom edge instead of filling it like the others.
  const [base, query = ""] = next.split("?");
  const kept = query.split("&").filter((part) => part && !/^(scale|translateX|translateY)=/i.test(part));
  return kept.length ? `${base}?${kept.join("&")}` : base;
};

const normalizeAvatarUrl = (value, allowAnyHttpUrl = false) => {
  const raw =
    typeof value === "string"
      ? value
      : value?.url || value?.secure_url || value?.uri || value?.src;

  if (typeof raw !== "string" || !raw.trim()) return "";

  const trimmed = raw.trim();

  // AI-generated avatars are saved as inline base64 images (see
  // authController.js updates.profilePhoto), not hosted files, so they never
  // have an http(s) host to whitelist — pass them through as-is.
  if (/^data:image\//i.test(trimmed)) return trimmed;

  if (!/^https?:\/\//i.test(trimmed)) return "";

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "";
  }

  const isGeneratedAvatar = SAFE_GENERATED_AVATAR_HOSTS.some(
    (host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`),
  );

  if (!allowAnyHttpUrl && !isGeneratedAvatar) return "";

  const normalizedUrl = parsed.toString();
  if (parsed.hostname === "api.dicebear.com") {
    return withDicebearBackground(
      normalizedUrl
        .replace(/\/svg(?=\?)/i, "/png")
        .replace(/\/svg\//i, "/png/"),
    );
  }

  return normalizedUrl;
};

const readFirstAvatarUrl = (source, paths, allowAnyHttpUrl = false) => {
  for (const path of paths) {
    const url = normalizeAvatarUrl(readNested(source, path), allowAnyHttpUrl);
    if (url) return url;
  }
  return "";
};

export const getAnonymousUserName = (
  source,
  fallback = ANONYMOUS_USER_NAME,
) => {
  const value = readFirst(source, [
    ["anonymous"],
    ["anonymousName"],
    ["anonName"],
    ["displayAnonymous"],
    ["user", "anonymous"],
    ["user", "anonymousName"],
    ["patient", "anonymous"],
    ["patient", "anonymousName"],
    ["otherParty", "anonymous"],
    ["otherParty", "anonymousName"],
    ["profile", "anonymous"],
  ]);

  return typeof value === "string" ? value : fallback;
};

export const getAnonymousUserGender = (source) => {
  const raw = String(
    readFirst(source, [
      ["gender"],
      ["user", "gender"],
      ["patient", "gender"],
      ["otherParty", "gender"],
      ["profile", "gender"],
      ["user", "profile", "gender"],
      ["patient", "profile", "gender"],
    ]) || "",
  ).toLowerCase();

  if (["male", "man", "boy", "m"].includes(raw)) return "male";
  if (["female", "woman", "girl", "f"].includes(raw)) return "female";
  return "other";
};

export const getAnonymousUserAvatar = (source) => {
  const gender = getAnonymousUserGender(source);
  if (gender === "male") return "👨";
  if (gender === "female") return "👩";
  return "👤";
};

// A cartoon avatar (same DiceBear "avataaars" style as the avatar picker) for
// a user who never picked one, so they don't show as a bare emoji next to
// users who did. Stable per user: the seed is their id (or name).
export const getDefaultAvatarUrl = ({ seed, gender } = {}) => {
  const female = String(gender || '').trim().toLowerCase() === 'female';
  const params = [
    `seed=${encodeURIComponent(String(seed || 'user'))}`,
    'radius=50',
    'backgroundColor=b6e3f4',
    `top[]=${female ? 'longButNotTooLong' : 'shortRound'}`,
    'topProbability=100',
    'hairColor[]=2c1b18',
    'skinColor[]=edb98a',
    'eyes[]=default',
    'eyebrows[]=defaultNatural',
    'mouth[]=smile',
    'clothes[]=blazerAndShirt',
    'facialHairProbability=0',
    'accessoriesProbability=0',
  ];
  return `https://api.dicebear.com/7.x/avataaars/png?${params.join('&')}`;
};

// DiceBear avatars carry their background in the URL. Some were saved with a
// white (or no) background, which disappears on white cards — force the same
// light-blue circle every preset avatar uses. Real photos are left untouched.
export const withDefaultAvatarBackground = (url) => {
  const value = String(url || '');
  if (!/dicebear\.com\//i.test(value)) return value;
  // The picker writes it as backgroundColor=… or backgroundColor[]=… (also %5B%5D).
  const bgParam = /([?&]backgroundColor(?:\[\]|%5B%5D)?=)[^&]*/gi;
  const withBg = bgParam.test(value)
    ? value.replace(bgParam, '$1b6e3f4')
    : `${value}${value.includes('?') ? '&' : '?'}backgroundColor=b6e3f4`;
  // Some pickers saved scale=85 (+ translate) — the figure then stopped short
  // of the circle's bottom edge, leaving a blue strip under the shoulders.
  const [base, query = ''] = withBg.split('?');
  const kept = query.split('&').filter((part) => part && !/^(scale|translateX|translateY)=/i.test(part));
  return kept.length ? `${base}?${kept.join('&')}` : base;
};

export const getAnonymousUserAvatarUrl = (source) => {
  const explicitAvatarUrl = readFirstAvatarUrl(
    source,
    [
      ["anonymousAvatarUrl"],
      ["anonymousAvatar"],
      ["avatarUrl"],
      ["avatarImage"],
      ["profileAvatarUrl"],
      ["profileAvatar"],
      ["selectedAvatar"],
      ["displayAvatar"],
      ["user", "anonymousAvatarUrl"],
      ["user", "anonymousAvatar"],
      ["user", "avatarUrl"],
      ["user", "avatarImage"],
      ["patient", "anonymousAvatarUrl"],
      ["patient", "anonymousAvatar"],
      ["patient", "avatarUrl"],
      ["patient", "avatarImage"],
      ["otherParty", "anonymousAvatarUrl"],
      ["otherParty", "anonymousAvatar"],
      ["otherParty", "avatarUrl"],
      ["otherParty", "avatarImage"],
      ["profile", "anonymousAvatarUrl"],
      ["profile", "anonymousAvatar"],
      ["profile", "avatarUrl"],
      ["profile", "avatarImage"],
    ],
    true,
  );

  if (explicitAvatarUrl) return explicitAvatarUrl;

  return readFirstAvatarUrl(
    source,
    [
      ["avatar"],
      ["profilePhoto"],
      ["profilePhoto", "url"],
      ["profilePic"],
      ["photoUrl"],
      ["image"],
      ["user", "avatar"],
      ["user", "profilePhoto"],
      ["user", "profilePhoto", "url"],
      ["user", "profilePic"],
      ["patient", "avatar"],
      ["patient", "profilePhoto"],
      ["patient", "profilePhoto", "url"],
      ["patient", "profilePic"],
      ["otherParty", "avatar"],
      ["otherParty", "profilePhoto"],
      ["otherParty", "profilePhoto", "url"],
      ["otherParty", "profilePic"],
      ["profile", "avatar"],
      ["profile", "profilePhoto"],
      ["profile", "profilePhoto", "url"],
    ],
    true,
  );
};

export const getAnonymousUserDisplay = (source) => ({
  name: getAnonymousUserName(source),
  gender: getAnonymousUserGender(source),
  avatar: getAnonymousUserAvatar(source),
  avatarUrl: getAnonymousUserAvatarUrl(source),
});

export const getAnonymousParticipantId = (source) =>
  source?.receiverId ||
  source?._id ||
  source?.id ||
  source?.userId ||
  source?.user_id ||
  source?.patientId ||
  source?.clientId ||
  source?.user?._id ||
  source?.user?.id ||
  source?.patient?._id ||
  source?.patient?.id ||
  source?.otherParty?._id ||
  source?.otherParty?.id ||
  null;
