// Conversation safety for the patient's chat with a consultant.
//
// The server block API is the source of truth. A local AsyncStorage ledger is
// retained for hiding messages/pushes that arrived during earlier block periods
// and for fast UI while the fresh server status is loading.
//   • Report goes to Humaeli support by email (support@humaeli.com) — the
//     phone's mail app opens with the report filled in, ready to send.
//
// Stored per consultant id:
//   { name, blockedAt: ISO | null (null = not blocked now),
//     periods: [{ from, to }] (earlier blocks), chatIds: [...] }
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter, Linking, Platform } from 'react-native';
import { SUPPORT_EMAIL } from '../config';
import axiosInstance from '../axiosConfig';

// ── Server block status (shared with the website) ─────────────────────────
// GET /api/chat/chat/{chatId}/block is the source of truth for both apps and
// the website: `blockedByUser` = the patient blocked the consultant. Screens
// read it fresh on chat open, before a call, on `chats:updated`, on reconnect
// and when the app returns to the foreground — never only from this phone.
const parseBlockFlag = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', '1', 'blocked', 'yes'].includes(v)) return true;
    if (['false', '0', 'unblocked', 'no'].includes(v)) return false;
  }
  return null;
};

const pickBlockFlag = (data, keys) => {
  const queue = [data];
  const seen = new Set();
  while (queue.length) {
    const source = queue.shift();
    if (!source || typeof source !== 'object' || seen.has(source)) continue;
    seen.add(source);
    for (const key of keys) {
      const parsed = parseBlockFlag(source[key]);
      if (parsed !== null) return parsed;
    }
    queue.push(source.data, source.chat, source.block, source.result);
  }
  return null;
};

/**
 * Fresh block status of a chat from the server.
 * Resolves { blockedByUser, blockedByCounselor } — each true / false, or null
 * when the server didn't say. Throws when the request fails.
 */
export const fetchChatBlockStatus = async (chatId) => {
  if (!chatId) return { blockedByUser: null, blockedByCounselor: null };
  const response = await axiosInstance.get(
    `/api/chat/chat/${encodeURIComponent(String(chatId))}/block`,
    { headers: { 'Cache-Control': 'no-cache' }, timeout: 15000 },
  );
  const data = response?.data;
  return {
    blockedByUser: pickBlockFlag(data, ['blockedByUser', 'isBlockedByUser', 'blocked_by_user']),
    blockedByCounselor: pickBlockFlag(data, ['blockedByCounselor', 'blockedByCounsellor', 'isBlockedByCounselor', 'blocked_by_counselor']),
  };
};

const BLOCKED_KEY = 'chatSafety:blockedConsultants';
// Fired after any block / unblock so open screens (chat list) refresh.
export const CHAT_BLOCK_EVENT = 'chatSafety:blockChanged';

export const getBlockMap = async () => {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(BLOCKED_KEY)) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

export const getBlockEntry = async (consultantId) =>
  (consultantId ? (await getBlockMap())[String(consultantId)] : null) || null;

export const isBlockActive = (entry) => Boolean(entry?.blockedAt);

export const isConsultantBlocked = async (consultantId) =>
  isBlockActive(await getBlockEntry(consultantId));

const timeOf = (value) => {
  const time = new Date(value || '').getTime();
  return Number.isNaN(time) ? null : time;
};

// True when something the consultant sent at `when` falls in a block — the
// current one or an earlier one. Unknown times count as "now".
export const isHiddenByBlock = (entry, when) => {
  if (!entry) return false;
  const time = timeOf(when) ?? Date.now();
  const active = timeOf(entry.blockedAt);
  if (active !== null && time >= active) return true;
  return (entry.periods || []).some((period) => {
    const from = timeOf(period.from);
    const to = timeOf(period.to);
    return from !== null && to !== null && time >= from && time <= to;
  });
};

// Blocks (blocked = true) or unblocks a consultant on this phone. `info.name`
// and `info.chatIds` let the chat list and notifications recognise the chat.
export const setConsultantBlocked = async (consultantId, blocked, info = {}) => {
  if (!consultantId) return null;
  const map = await getBlockMap();
  const key = String(consultantId);
  const entry = map[key] || { periods: [], chatIds: [] };
  const chatIds = [...new Set([...(entry.chatIds || []), ...(info.chatIds || [])].filter(Boolean).map(String))];
  let next;
  if (blocked) {
    next = { ...entry, name: info.name || entry.name || '', chatIds, blockedAt: entry.blockedAt || new Date().toISOString() };
  } else {
    const periods = entry.blockedAt
      ? [...(entry.periods || []), { from: entry.blockedAt, to: new Date().toISOString() }]
      : entry.periods || [];
    next = { ...entry, chatIds, blockedAt: null, periods };
  }
  map[key] = next;
  await AsyncStorage.setItem(BLOCKED_KEY, JSON.stringify(map));
  DeviceEventEmitter.emit(CHAT_BLOCK_EVENT, { consultantId: key, blocked });
  return next;
};

// The block entry a push / chat-list item belongs to: by the consultant's id
// or, failing that, by one of the chat's ids.
export const findBlockEntry = (map, { consultantIds = [], chatIds = [] }) => {
  for (const id of consultantIds.filter(Boolean).map(String)) {
    if (map[id]) return map[id];
  }
  const wanted = chatIds.filter(Boolean).map(String);
  if (!wanted.length) return null;
  return Object.values(map).find((entry) => (entry.chatIds || []).some((id) => wanted.includes(String(id)))) || null;
};

// ── Telling the consultant ────────────────────────────────────────────────
// Legacy notice strings are retained only to recognize and hide messages made
// by older app builds. Current builds use the server block API and do not post
// a block/unblock status as an ordinary chat message.
export const BLOCK_NOTICE = '🚫 This user has blocked you. Your messages and calls will not be delivered.';
export const UNBLOCK_NOTICE = '✅ This user has unblocked you. You can message them again.';

// Records which state ('blocked' | 'unblocked') the consultant has been told,
// so a notice that failed to send (offline) is sent when the chat next opens.
export const markBlockNotified = async (consultantId, state) => {
  if (!consultantId) return null;
  const map = await getBlockMap();
  const key = String(consultantId);
  if (!map[key]) return null;
  map[key] = { ...map[key], notified: state };
  await AsyncStorage.setItem(BLOCKED_KEY, JSON.stringify(map));
  return map[key];
};

// The notice the consultant still needs for `entry`, or null when up to date.
export const pendingBlockNotice = (entry) => {
  if (!entry) return null;
  const state = isBlockActive(entry) ? 'blocked' : 'unblocked';
  if (entry.notified === state) return null;
  // Never blocked-and-told before and not blocked now: nothing to undo.
  if (state === 'unblocked' && !entry.notified) return null;
  return state;
};

// 'blocked' | 'unblocked' | null for a message's text.
export const blockNoticeKind = (text) => {
  const value = String(text || '').trim();
  const normalized = value
    .replace(/[✅🚫]/gu, '')
    .trim()
    .toLowerCase();

  // The API and older app builds use slightly different system wording. All
  // of these are status notices, not consultant/user chat bubbles.
  if (
    normalized.startsWith('this user has unblocked you') ||
    /\b(?:user|patient) (?:has )?unblocked you\b/.test(normalized) ||
    /\buser (?:has )?unblocked (?:this|the) chat\b/.test(normalized) ||
    /\bchat (?:has been |was )?unblocked by (?:the )?user\b/.test(normalized)
  ) return 'unblocked';
  if (
    normalized.startsWith('this user has blocked you') ||
    /\b(?:user|patient) (?:has )?blocked you\b/.test(normalized) ||
    /\buser (?:has )?blocked (?:this|the) chat\b/.test(normalized) ||
    /\bchat (?:has been |was )?blocked by (?:the )?user\b/.test(normalized)
  ) return 'blocked';
  return null;
};

// The patient's latest notice in `messages` as { kind, at } (at = ms), or
// null. `isFromPatient` says which messages the patient sent (only theirs count).
export const latestBlockNotice = (messages = [], isFromPatient) => {
  let latest = null;
  messages.forEach((message) => {
    const kind = blockNoticeKind(message?.text ?? message?.content);
    if (!kind || !isFromPatient(message)) return;
    const at = timeOf(message.fullTime || message.createdAt || message.timestamp) ?? Date.now();
    if (!latest || at >= latest.at) latest = { kind, at };
  });
  return latest;
};

export const isBlockedByNotices = (messages = [], isFromPatient) =>
  latestBlockNotice(messages, isFromPatient)?.kind === 'blocked';

// ── Consultant side: remembering a block ──────────────────────────────────
// Clearing a chat deletes the notice too, so the consultant's app keeps the
// last notice it saw per patient on the phone ({ kind, at }). A block then
// survives "Clear chat" until the patient's unblock notice arrives.
const SEEN_KEY = 'chatSafety:blockedByPatient';

const readSeen = async () => {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(SEEN_KEY)) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

export const getSeenBlock = async (patientKey) =>
  (patientKey ? (await readSeen())[String(patientKey)] : null) || null;

export const saveSeenBlock = async (patientKey, notice) => {
  if (!patientKey || !notice) return;
  const seen = await readSeen();
  seen[String(patientKey)] = { kind: notice.kind, at: notice.at };
  await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(seen));
};

// The newer of the notice in the chat and the remembered one.
export const newerBlockNotice = (a, b) => {
  if (!a) return b || null;
  if (!b) return a;
  return a.at >= b.at ? a : b;
};

export const REPORT_REASONS = [
  { id: 'inappropriate', label: 'Inappropriate or offensive messages' },
  { id: 'harassment', label: 'Harassment or threats' },
  { id: 'unprofessional', label: 'Unprofessional behaviour' },
  { id: 'payment', label: 'Asked for payment or contact outside Humaeli' },
  { id: 'medical', label: 'Unsafe or wrong medical advice' },
  { id: 'fake', label: 'Fake profile or impersonation' },
  { id: 'spam', label: 'Spam or scam' },
  { id: 'other', label: 'Something else' },
];

// Opens the mail app with the report to support filled in. Resolves true once
// the mail app opened; throws an Error with the support address otherwise.
export const emailConsultantReport = async ({
  reasonId,
  details = '',
  consultant = {},
  chatId = '',
  userId = '',
  alsoBlocked = false,
}) => {
  const reason = REPORT_REASONS.find((item) => item.id === reasonId)?.label || 'Not specified';
  const name = consultant.fullName || consultant.name || 'Consultant';
  const subject = `Chat report: ${name} — ${reason}`;
  const body = [
    'Hello Humaeli Support,',
    '',
    'I want to report a consultant from my chat.',
    '',
    `Reason: ${reason}`,
    `Details: ${details.trim() || '-'}`,
    '',
    `Consultant: ${name}`,
    `Consultant ID: ${consultant.id || consultant._id || '-'}`,
    `Chat ID: ${chatId || '-'}`,
    `My user ID: ${userId || '-'}`,
    `Blocked by me: ${alsoBlocked ? 'Yes' : 'No'}`,
    `Reported on: ${new Date().toString()}`,
    `App: Humaeli (${Platform.OS})`,
  ].join('\n');
  const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    throw new Error(`No email app found. Please email ${SUPPORT_EMAIL} with your report.`);
  }
};
