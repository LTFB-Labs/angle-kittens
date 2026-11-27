// @ts-check
// Angle Kittens inside LevAcademy: the shell loads this module in its sandboxed frame and calls mount().
// The game is the same as when it is opened alone (index.html); here its scores are kept by the shell for this child
// (appData 'scores', the child's own ranking) and cups give badges in the child's profile.
import { defineApp } from '../core/academy-core/app.js';
import { startApp } from './main.js';

/** Badges for a part of the story done. */
const WORLD_BADGES = {
  1: { code: 'our-house', name: 'Нашата къща', icon: 'core:medal-bronze', reason: 'Мина нашата къща: остри, прави и тъпи ъгли' },
  2: { code: 'protractor', name: 'Транспортир', icon: 'core:medal-silver', reason: 'Мери ъглите с транспортир до съседната къща' },
  3: { code: 'rescue', name: 'Спасител', icon: 'core:trophy', reason: 'Сметна ъглите и спаси котката-помощник' },
};

/** Badges for cups knocked over in one game of the practice. */
const BADGES = {
  1: { code: 'first-cup', name: 'Първа чаша', icon: 'core:star', reason: 'Събори първата си чаша' },
  6: { code: 'degrees', name: 'Градуси', icon: 'core:medal-bronze', reason: 'Стигна до нивата с градуси' },
  15: { code: 'sharp-eye', name: 'Точно око', icon: 'core:medal-silver', reason: 'Събори 15 чаши в една игра' },
  25: { code: 'cup-master', name: 'Майстор на ъглите', icon: 'core:trophy', reason: 'Събори 25 чаши в една игра' },
};

export default defineApp({
  id: 'angle-kittens',
  name: 'Angle Kittens',
  description: 'Скачай под точния ъгъл, мери с транспортир, смятай с триъгълници и спаси котката-помощник.',
  icon: 'icon.svg',
  route: 'angle-kittens',
  contract: 2,
  permissions: ['user', 'settings', 'storage', 'badges'],

  async mount(el, core) {
    document.documentElement.lang = 'bg';
    document.title = 'Angle Kittens';
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('game.css', import.meta.url).href }));
    document.head.append(Object.assign(document.createElement('meta'), { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }));

    const [user, settings] = await Promise.all([core.getUser(), core.getSettings()]);
    const earned = new Set(user && 'badges' in user ? user.badges.filter((b) => b.app === 'angle-kittens').map((b) => b.code) : []);

    const grant = (badge) => {
      if (!badge || earned.has(badge.code)) return;
      earned.add(badge.code);
      core.grantUserBadge({ ...badge, description: 'Играта „Angle Kittens“' })
        .catch((error) => console.warn('Значката не се даде:', error));
    };

    return startApp(el, {
      sound: settings.sound,
      loadProgress: async () => (await core.appData.get('progress', 'main')) || null,
      saveProgress: (progress) => core.appData.put('progress', { id: 'main', ...progress }),
      loadScores: () => core.appData.all('scores'),
      saveScore: (score) => core.appData.put('scores', { id: score.at, ...score }),
      onPoint: (cups) => grant(BADGES[cups]),
      onWorld: (world) => grant(WORLD_BADGES[world]),
    });
  },
});
