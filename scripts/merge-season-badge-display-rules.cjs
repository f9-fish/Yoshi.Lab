'use strict';

const fs = require('node:fs');
const { merge: mergeAchievements } = require('./merge-season-achievement-rules.cjs');
const original = require('../firebase-season-achievements.rules.proposed.json').rules.seasonAchievements;
const { isDeepStrictEqual } = require('node:util');
const registered = "auth != null && auth.token.firebase.sign_in_provider === 'google.com' && auth.token.email_verified === true && root.child('studentProfiles').child(auth.uid).exists()";

function merge(existing) {
  const rules = existing?.rules;
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw Error('現行Rulesが必要です');
  if (['.read', '.write'].some(key => Object.hasOwn(rules,key) && rules[key] !== false && rules[key] !== 'false') ||
      Object.keys(rules).some(key => key.startsWith('$'))) throw Error('ルートの包括的な許可またはワイルドカードを確認してください');
  const base = Object.hasOwn(rules, 'seasonAchievements') ? existing : mergeAchievements(existing);
  if (!isDeepStrictEqual(base.rules.seasonAchievements, original)) throw Error('既存の実績Rulesを個別に確認してください');
  for (const key of ['seasonBadgeDetails','seasonBadgePreferences']) {
    if (Object.hasOwn(rules,key)) throw Error('既存のバッジ表示Rulesを確認してください');
  }
  return { ...base, rules: {
    ...base.rules,
    seasonBadgeDetails: {
      '.write': false,
      '$season': { '$uid': { '.read': registered } },
    },
    seasonBadgePreferences: {
      '.read': registered,
      '$uid': {
        '.write': registered + ' && auth.uid === $uid',
        '.validate': "newData.isString() && (newData.val() === 'hidden' || (newData.val().matches(/^[0-9]{4}-S[1-9][0-9]*$/) && root.child('seasonAchievements').child(newData.val()).child('students').child($uid).exists() && root.child('seasonAchievements').child(newData.val()).child('ranking').child('badges').child($uid).exists()))",
      },
    },
  } };
}

if (require.main === module) {
  try {
    const [input, output] = process.argv.slice(2);
    if (!input || !output) throw Error('現行Rulesと統合先を指定してください');
    const proposed = merge(JSON.parse(fs.readFileSync(input, 'utf8')));
    fs.writeFileSync(output, JSON.stringify(proposed, null, 2) + '\n', {flag:'wx',mode:0o600});
  } catch (e) {
    console.error(e.message);
    process.exitCode=1;
  }
}
module.exports = { merge };
