const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { openApp, goto } = require('./helpers');

/* ============================================================
   Android-app: de pagina praat met de telefoon via window.GymWaveNative.
   Hier speelt een nep-object de app na en tellen we wat de pagina vraagt.
   ============================================================ */

async function asApp(page) {
  await page.addInitScript(() => {
    window.__calls = [];
    window.GymWaveNative = {
      speak: (t, interrupt, rate) => window.__calls.push(['speak', t, interrupt, rate]),
      stopSpeaking: () => window.__calls.push(['stop']),
      keepScreenOn: (on) => window.__calls.push(['screen', on]),
      saveFile: (name, mime, content) => { window.__calls.push(['save', name, mime, content.length]); return true; },
    };
  });
  return openApp(page);
}
const calls = (page, kind) => page.evaluate(k => window.__calls.filter(c => c[0] === k), kind);

test.describe('Android-app', () => {
  test('de coach leest voor via de telefoon, ook met de coach-knop uit en aan', async ({ page }) => {
    const errors = await asApp(page);
    expect(await page.evaluate(() => voiceCoach.available())).toBe(true);
    await page.evaluate(() => { const c = store.coach(); c.enabled = true; store.setCoach(c); voiceCoach.speak('Hallo daar', { interrupt: true }); });
    const spoken = await calls(page, 'speak');
    expect(spoken[spoken.length - 1].slice(1, 3)).toEqual(['Hallo daar', true]);
    // uitgezet = niets meer zeggen, en meteen stil
    await page.evaluate(() => { toggleCoachFromHeader(); voiceCoach.speak('Mag niet'); });
    expect((await calls(page, 'speak')).map(c => c[1])).not.toContain('Mag niet');
    expect((await calls(page, 'stop')).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('het scherm blijft aan tijdens een training, en daarna niet meer', async ({ page }) => {
    await asApp(page);
    await goto(page, 'homeworkout');
    expect((await calls(page, 'screen')).pop()).toEqual(['screen', true]);
    await goto(page, 'home');
    expect((await calls(page, 'screen')).pop()).toEqual(['screen', false]);
    await page.click('#enter-gym');
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-session');
    expect((await calls(page, 'screen')).pop()).toEqual(['screen', true]);
  });

  test('de terugknop sluit eerst een venster en gaat dan terug tot Home', async ({ page }) => {
    await asApp(page);
    await goto(page, 'home');
    await goto(page, 'thuis');
    await goto(page, 'homeworkout');
    await page.evaluate(() => showModal('Test', 'test', () => {}));
    expect(await page.evaluate(() => gymwaveBack())).toBe(true);
    await expect(page.locator('#modal.show')).toHaveCount(0);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-homeworkout');
    expect(await page.evaluate(() => gymwaveBack())).toBe(true);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-thuis');
    expect(await page.evaluate(() => gymwaveBack())).toBe(true);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-home');
    // vanaf Home is er niets meer terug: de app gaat naar de achtergrond
    expect(await page.evaluate(() => gymwaveBack())).toBe(false);
  });

  test('exporteren schrijft de back-up via de app naar Downloads', async ({ page }) => {
    await asApp(page);
    await goto(page, 'settings');
    await page.click('#export-data');
    const saved = await calls(page, 'save');
    expect(saved).toHaveLength(1);
    expect(saved[0][1]).toMatch(/^gymwave-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(saved[0][2]).toBe('application/json');
    expect(saved[0][3]).toBeGreaterThan(100);
    await expect(page.locator('#toast')).toContainText('Opgeslagen in Downloads');
  });

  test('in de browser verandert er niets: geen telefoon-object, terug werkt ook', async ({ page }) => {
    const errors = await openApp(page);
    expect(await page.evaluate(() => typeof window.GymWaveNative)).toBe('undefined');
    await goto(page, 'stats');
    expect(await page.evaluate(() => gymwaveBack())).toBe(true);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-home');
    expect(errors).toEqual([]);
  });

  test('de app-instellingen kloppen: staand, internet, updates van de eigen Pages-site', async () => {
    const root = path.resolve(__dirname, '..', 'android');
    const manifest = fs.readFileSync(path.join(root, 'AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android:screenOrientation="portrait"');
    expect(manifest).toContain('android.permission.INTERNET');
    const java = fs.readFileSync(path.join(root, 'src/nl/gymwave/app/MainActivity.java'), 'utf8');
    expect(java).toContain('https://constantdynamics.github.io/Gymmen/index.html');
    // de versieregel die de app vergelijkt, staat echt zo in index.html
    const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
    expect(html).toMatch(/^const APP_VERSION = "dev";$/m);
    expect(java).toContain('const APP_VERSION = \\"([^\\"]*)\\";');
  });
});
