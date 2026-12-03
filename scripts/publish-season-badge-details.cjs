'use strict';

const { parseArgs } = require('node:util');
const { isDeepStrictEqual } = require('node:util');
const { period, sourceHash } = require('./season-achievements.cjs');
const { databaseOrigin } = require('./season-achievement-source.cjs');

function project(snapshot, season, now = Date.now()) {
  const { cutoff } = period(season);
  const metadata = snapshot?.metadata;
  if (now < cutoff || metadata?.seasonId !== season || metadata.cutoff !== cutoff ||
      !Number.isSafeInteger(metadata.createdAt) || metadata.createdAt < cutoff || metadata.createdAt > now ||
      !/^[a-f0-9]{64}$/.test(metadata.sourceHash || '') || metadata.schemaVersion !== 1) {
    throw Error('確定済みの実績が確認できません');
  }
  const students = Object.entries(snapshot.students || {});
  if (!students.length || students.length !== metadata.count) throw Error('確定済み実績の件数が一致しません');
  const positions = new Set();
  const projection = Object.create(null);
  for (const [uid, row] of students) {
    const { finalPosition, seasonXp } = row;
    const badge = snapshot.ranking?.badges?.[uid];
    if (row.seasonId !== season || !badge || badge.finalRankTier !== row.finalRankTier || badge.badgeType !== row.badgeType ||
        !Number.isSafeInteger(finalPosition) || finalPosition < 1 || finalPosition > students.length || positions.has(finalPosition) ||
        !Number.isSafeInteger(seasonXp) || seasonXp < 0 || seasonXp > 99999999) throw Error('確定済みのバッジ情報が一致しません');
    positions.add(finalPosition);
    projection[uid] = { finalPosition, seasonXp };
  }
  return projection;
}

async function publishProjection(ref, projection) {
  const result = await ref.transaction(existing => existing === null ? projection : undefined);
  if (!isDeepStrictEqual(result.snapshot.val(), { ...projection })) throw Error('既存の公開詳細を保護しました');
  return result.committed ? 'published' : 'already-published';
}

async function main() {
  const { values } = parseArgs({ options: {
    season: { type: 'string' }, 'database-url': { type: 'string' }, 'project-id': { type: 'string' },
    'publish-sha256': { type: 'string' },
  } });
  if (!values.season || !values['project-id'] || process.env.FIREBASE_DATABASE_EMULATOR_HOST) throw Error('対象シーズン・プロジェクトを確認してください');
  const databaseURL = databaseOrigin(values['database-url']);
  const { id, path, cutoff } = period(values.season);
  if (Date.now() < cutoff) throw Error('終了時刻より前には公開できません');
  const load = require('node:module').createRequire(require.resolve('../studio-functions/package.json'));
  const { applicationDefault, deleteApp, initializeApp } = load('firebase-admin/app');
  const { getDatabase } = load('firebase-admin/database');
  const app = initializeApp({ credential: applicationDefault(), databaseURL, projectId: values['project-id'] });
  try {
    const db = getDatabase(app);
    const data = (await db.ref(path).get()).val();
    const projection = project(data, id);
    const sha256 = sourceHash(JSON.stringify([databaseURL, values['project-id'], id, data.metadata.sourceHash,
      Object.entries(projection).sort(([a],[b])=>a<b?-1:a>b?1:0)]));
    const supplied = values['publish-sha256'];
    if (supplied !== undefined && supplied !== sha256) throw Error('ドライランの照合値が一致しません');
    const status = supplied ? await publishProjection(db.ref('seasonBadgeDetails/' + id), projection) : 'dry-run';
    console.log(JSON.stringify({ status, season: id, count: Object.keys(projection).length, sha256 }));
  } finally {
    await deleteApp(app);
  }
}
if (require.main === module) main().catch(e=>{ console.error(e.message); process.exitCode = 1; });
module.exports = { project, publishProjection };
