'use strict';

require('../practice-xp.js');
const { forEachEarned } = require('../learning-xp.js');
const { bonuses, today } = require('../weekly-daily.js');
const { get, standings } = require('../yoshi-ranks-v14.js');
const { createHash } = require('node:crypto');

const seasonId = '2026-S3';
const periods = {
  '2026-S3': ['2026-10-01T00:00:00+09:00', '2026-11-28T00:00:00+09:00', 'SEASON 1'],
  '2026-S4': ['2026-11-28T00:00:00+09:00', '2027-02-26T00:00:00+09:00', 'SEASON 2'],
};
function period(id = seasonId) {
  if (!Object.hasOwn(periods, id)) throw Error('実績集計の対象シーズンを確認してください');
  const [start, cutoff, label] = periods[id];
  return { id, start: Date.parse(start), cutoff: Date.parse(cutoff), label, path: 'seasonAchievements/' + id };
}
const { cutoff, path } = period();
const tiers = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Radiant'];
const validUid = uid => /^[^.#$\[\]/\x00-\x1f\x7f]+$/.test(uid) && !['__proto__', 'constructor', 'prototype'].includes(uid);

function makeBadge(tier, position, label = period().label) {
  if (tier === 'Radiant' && position >= 1 && position <= 10) {
    return { badgeType: 'radiant_top10', badgeLabel: 'TOP 10 RADIANT #' + position };
  }
  return { badgeType: 'season_record', badgeLabel: label + ' ' + tier };
}

function summarize(records, { start, cutoff }) {
  // Daily is assigned to its original attempt date by live XP. A finish at or
  // after the cutoff must not turn an unfinished attempt into a final result.
  const rows = Object.values(records || {}).filter(row => row && Number(row.createdAt) < cutoff &&
    (row.dailyV1 !== true || row.dailyCompleted !== true || row.finishedAt == null ||
      Number(row.finishedAt) < cutoff));
  const days = new Set();
  let xp = 0;
  forEachEarned(rows, (row, earned) => {
    const ts = Number(row.createdAt);
    if (ts < start || (row.dailyV1 === true && row.dailyCompleted !== true)) return;
    xp += earned;
    days.add(today(ts));
  });
  const weeklyBonusXp = bonuses(rows, cutoff - 1).reduce((total, bonus) =>
    total + (bonus.earnedAt >= start && bonus.earnedAt < cutoff ? bonus.xp : 0), 0);
  return { seasonXp: Math.min(xp + weeklyBonusXp, 99999999), studyDays: days.size, weeklyBonusXp };
}

// Pure calculation shared by the verified finalizer and the offline candidate audit.
function rankCandidates({ studentProfiles, learningRecords }, selected) {
  const { id: seasonId, cutoff } = selected;
  if (!studentProfiles || typeof studentProfiles !== 'object' || Array.isArray(studentProfiles) ||
      !learningRecords || typeof learningRecords !== 'object' || Array.isArray(learningRecords)) {
    throw Error('studentProfiles と learningRecords が必要です');
  }
  const summaries = new Map();
  const roster = Object.create(null);
  for (const [uid, profile] of Object.entries(studentProfiles)) {
    if (!validUid(uid) || !profile || typeof profile.name !== 'string' || !profile.name.trim()) {
      throw Error('不正なプロフィールがあります');
    }
    if (Number(profile.createdAt) >= cutoff) continue;
    const summary = summarize(learningRecords[uid], selected);
    summaries.set(uid, summary);
    roster[uid] = { name: profile.name.trim(), seasonId, seasonXP: summary.seasonXp };
  }
  if (!summaries.size) throw Error('対象のプロフィールがありません');
  return standings(roster, { id: seasonId }).map((row, index) => {
    const finalPosition = index + 1;
    const rank = get(row.seasonXP, index);
    const finalRankTier = tiers[rank.tier];
    return { id: row.id, name: row.name, finalPosition, finalRankTier, rankTitle: rank.name,
      ...summaries.get(row.id), ...makeBadge(finalRankTier, finalPosition, selected.label) };
  });
}

function buildSnapshot(source, { now = Date.now(), sourceHash, season = seasonId } = {}) {
  const selected = period(season);
  const { id: seasonId, cutoff } = selected;
  if (!Number.isFinite(now) || now < cutoff) throw Error('終了時刻より前には確定できません');
  if (source.asOf !== cutoff || !/^[a-f0-9]{64}$/.test(sourceHash || '')) {
    throw Error('締切時点のエクスポートとSHA-256が必要です');
  }
  const rows = rankCandidates(source, selected);
  const students = Object.create(null);
  const badges = Object.create(null);
  const top10 = Object.create(null);
  for (const row of rows) {
    const { finalPosition, finalRankTier, badgeType, badgeLabel, seasonXp, studyDays } = row;
    const badge = { badgeType, badgeLabel };
    students[row.id] = { seasonId, finalRankTier, highestRankTier: 'unknown', finalPosition,
      seasonXp, studyDays, ...badge, createdAt: now };
    badges[row.id] = { finalRankTier, ...badge, ...(badge.badgeType === 'radiant_top10' ? { finalPosition } : {}) };
    if (finalPosition <= 10) top10[finalPosition] = { name: row.name, finalPosition, ...badges[row.id] };
  }
  return { metadata: { seasonId, cutoff, sourceHash, count: rows.length, createdAt: now, schemaVersion: 1,
    locale: Intl.Collator().resolvedOptions().locale }, students, ranking: { badges, top10 } };
}

function sourceHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function publishOnce(ref, snapshot) {
  // One RTDB transaction covers private records, display data and audit metadata.
  // Admin SDK has no optimistic UI; a retry after lost acknowledgement reads the winner.
  const result = await ref.transaction(existing => existing === null ? snapshot : undefined);
  const metadata = result.snapshot.val()?.metadata;
  for (const key of ['seasonId', 'sourceHash', 'schemaVersion', 'count', 'locale']) {
    if (metadata?.[key] !== snapshot.metadata[key]) throw Error('別の確定結果が存在します。既存データを保護しました');
  }
  return { status: result.committed ? 'published' : 'already-published', ...metadata };
}

module.exports = { buildSnapshot, cutoff, makeBadge, path, publishOnce, sourceHash, period, rankCandidates };
