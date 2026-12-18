const { test, expect } = require('@playwright/test');
const { openApp, seedHistory, goto, visibleGlyphs } = require('./helpers');

/* ============================================================
   Feedbackronde: open vragen, do's & don'ts, gevoelskleur,
   hero-schakelaars en de PR-definitie
   ============================================================ */

/* Apparaten waarvan de open vraag in het standaardschema écht nog leeft: hun
   standaardgewicht ligt onder de drempel waarboven de vraag vervalt. */
const OPEN_MACHINE = 'Shoulder Press';       // 14 kg, drempel 23
const OPEN_MACHINE_2 = 'Horizontal Row (Pulley)'; // 27,3 kg, drempel 36

/** Opent een oefeningkaart in de sessie op naam en geeft de body terug. */
async function openExercise(page, name) {
  await page.click('#enter-gym');
  await page.locator('.mc-header', { hasText: name }).first().click();
  await page.waitForTimeout(250);
  return page.locator('.machine-card.open .mc-body');
}

/** Klapt het do's & don'ts-blok van de open kaart uit (details staat dicht). */
async function openDosDonts(page) {
  await page.evaluate(() => {
    const b = document.querySelector('.machine-card.open .tip-body[data-tips]');
    if (b && b.closest('details')) b.closest('details').open = true;
  });
  await page.waitForTimeout(150);
}


/* Datums in deze tests zijn relatief aan vandaag: vaste datums vallen na verloop van
   tijd buiten het standaard statistiek-bereik van een maand en laten tests dan zakken.
   De berekening staat inline omdat hij binnen page.evaluate in de browser draait. */

test.describe('Gewichtsstapel van de chest press', () => {
  test('komt uit de foto: 14 t/m 104 kg, geen plaatje van 9', async ({ page }) => {
    await openApp(page);
    const stack = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').stack);
    expect(stack).toEqual([14, 18, 23, 29, 36, 43, 50, 57, 63, 70, 77, 84, 90, 97, 104]);
  });

  test('de chest press heeft geen openstaande vraag meer', async ({ page }) => {
    await openApp(page);
    const open = await page.evaluate(() =>
      machinesWithOpenQuestion().map(m => m.name));
    expect(open).not.toContain('Seated Chest Press');
  });

  test('een bestaande stapel met 9 kg wordt eenmalig bijgewerkt', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.find(m => m.name === 'Seated Chest Press').stack = [9, 14, 18, 23];
      store.setMachines(ms);
      const p = store.profile();
      delete p.chestStackPhoto2607;
      localStorage.setItem('gymwave_profile', JSON.stringify(p));
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const stack = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').stack);
    expect(stack[0]).toBe(14);
    expect(stack).toHaveLength(15);
  });

  test('de belangrijke tip over niet doorstrekken staat erbij', async ({ page }) => {
    await openApp(page);
    const tips = await page.evaluate(() =>
      machineExtraTips(store.machines().find(m => m.name === 'Seated Chest Press')));
    expect(tips[0]).toMatch(/180 graden/);
  });
});

test.describe('Openstaande vragen: beantwoorden bij de oefening', () => {
  test('een apparaat met open vraag toont het blok met foto- en tekstoptie', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, OPEN_MACHINE);
    await expect(body.locator('.ask-box')).toHaveCount(1);
    await expect(body.locator('.ask-photo')).toHaveCount(1);
    await expect(body.locator('.ask-text')).toHaveCount(1);
    await expect(body.locator('.ask-moot')).toHaveCount(1);
  });

  test('gewichten als tekst doorgeven zet de gewichtsstapel meteen goed', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, OPEN_MACHINE);
    await body.locator('.ask-text').fill('5, 9, 14, 18, 23, 29');
    await body.locator('.ask-send').click();
    await expect(page.locator('#modal.show')).toHaveCount(1);
    await page.click('#modal-confirm');
    await page.waitForTimeout(250);
    const stack = await page.evaluate(n =>
      store.machines().find(m => m.name === n).stack, OPEN_MACHINE);
    expect(stack).toEqual([5, 9, 14, 18, 23, 29]);
    // vraag is afgehandeld en verdwijnt uit de lijst
    const open = await page.evaluate(() => machinesWithOpenQuestion().map(m => m.name));
    expect(open).not.toContain(OPEN_MACHINE);
  });

  test('annuleren bewaart het antwoord maar laat de stapel staan', async ({ page }) => {
    await openApp(page);
    const before = await page.evaluate(n =>
      store.machines().find(m => m.name === n).stack, OPEN_MACHINE);
    const body = await openExercise(page, OPEN_MACHINE);
    await body.locator('.ask-text').fill('5, 9, 14, 18, 23, 29');
    await body.locator('.ask-send').click();
    await page.click('#modal-cancel');
    await page.waitForTimeout(250);
    const after = await page.evaluate(n =>
      store.machines().find(m => m.name === n).stack, OPEN_MACHINE);
    expect(after).toEqual(before);
    const ans = await page.evaluate(n => store.answers()[n], OPEN_MACHINE);
    expect(ans.text).toBe('5, 9, 14, 18, 23, 29');
    expect(ans.resolved).toBe(true);
  });

  test('een kort antwoord wordt bewaard zonder de stapel aan te raken', async ({ page }) => {
    await openApp(page);
    const before = await page.evaluate(n =>
      store.machines().find(m => m.name === n).stack, OPEN_MACHINE);
    const body = await openExercise(page, OPEN_MACHINE);
    await body.locator('.ask-text').fill('nee, 9 kg is de lichtste');
    await body.locator('.ask-send').click();
    await page.waitForTimeout(250);
    await expect(page.locator('#modal.show')).toHaveCount(0);
    const ans = await page.evaluate(n => store.answers()[n], OPEN_MACHINE);
    expect(ans.text).toBe('nee, 9 kg is de lichtste');
    expect(ans.resolved).toBe(true);
    expect(await page.evaluate(n =>
      store.machines().find(m => m.name === n).stack, OPEN_MACHINE)).toEqual(before);
  });

  test('"hoeft niet" sluit de vraag zonder iets in te vullen', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, OPEN_MACHINE_2);
    await body.locator('.ask-moot').click();
    await page.waitForTimeout(250);
    const open = await page.evaluate(() => machinesWithOpenQuestion().map(m => m.name));
    expect(open).not.toContain(OPEN_MACHINE_2);
  });

  test('parseWeightList leest kommagetallen en losse getallen los uit elkaar', async ({ page }) => {
    await openApp(page);
    expect(await page.evaluate(() => parseWeightList('9, 14, 18, 23'))).toEqual([9, 14, 18, 23]);
    expect(await page.evaluate(() => parseWeightList('9,14,18'))).toEqual([9, 14, 18]);
    expect(await page.evaluate(() => parseWeightList('losse gewichtjes van 2,3 kg'))).toEqual([2.3]);
  });
});

test.describe('Geen vraag meer als je er allang boven traint', () => {
  test('een gemiddelde boven de drempel laat de vraag vervallen', async ({ page }) => {
    await openApp(page);
    const res = await page.evaluate(n => {
      const m = store.machines().find(x => x.name === n);
      const before = !!openQuestionFor(m);
      // vier sessies ruim boven de drempel van 23 kg
      store.setSessions([1, 2, 3, 4].map((i) => ({
        id: 's' + i, date: new Date(Date.now() - (10 - i) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m.id, weight: 43 }],
      })));
      return { before, after: !!openQuestionFor(store.machines().find(x => x.id === m.id)) };
    }, OPEN_MACHINE);
    expect(res.before).toBe(true);
    expect(res.after).toBe(false);
  });

  test('een gemiddelde onder de drempel houdt de vraag gewoon staan', async ({ page }) => {
    await openApp(page);
    const open = await page.evaluate(n => {
      const m = store.machines().find(x => x.name === n);
      store.setSessions([{ id: 's1', date: new Date(Date.now() - (9) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m.id, weight: 14 }] }]);
      return !!openQuestionFor(store.machines().find(x => x.id === m.id));
    }, OPEN_MACHINE);
    expect(open).toBe(true);
  });

  test('de Pulldown vraagt uit zichzelf niets: je traint er al boven', async ({ page }) => {
    await openApp(page);
    // standaardgewicht 36 kg, drempel 36 — dus meteen afgehandeld zonder foto
    const open = await page.evaluate(() => machinesWithOpenQuestion().map(m => m.name));
    expect(open).not.toContain('Pulldown');
    expect(open).not.toContain('Seated Leg Press'); // 109 kg, ruim boven 86
    expect(open).toContain('Shoulder Press');
  });

  test('de banner in de sessie noemt alleen wat nog echt open staat', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(250);
    const txt = await page.locator('.photo-banner').innerText();
    expect(txt).toContain('Shoulder Press');
    expect(txt).not.toContain('Pulldown');
    expect(txt).not.toContain('Seated Chest Press');
    expect(txt).not.toContain('Leg Curl'); // foto binnen, stapel staat erin
  });

  test('een vraag zonder drempel vervalt nooit vanzelf', async ({ page }) => {
    await openApp(page);
    const open = await page.evaluate(() => {
      // stapel volledig onbekend: dan helpt een hoog gemiddelde niet, de vraag blijft
      MACHINE_OPEN_QUESTIONS['Dumbells'] = { q: 'test', mootAbove: null };
      const m = store.machines().find(x => x.name === 'Dumbells');
      store.setSessions([{ id: 's1', date: new Date(Date.now() - (9) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m.id, weight: 200 }] }]);
      return !!openQuestionFor(store.machines().find(x => x.id === m.id));
    });
    expect(open).toBe(true);
  });
});

test.describe('Gewichtsstapel van de leg curl', () => {
  test('komt uit de foto: 9 t/m 90 kg, veertien platen', async ({ page }) => {
    await openApp(page);
    const stack = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Leg Curl').stack);
    expect(stack).toEqual([9, 14, 18, 23, 29, 36, 43, 50, 57, 63, 70, 77, 84, 90]);
  });

  test('de leg curl heeft geen openstaande vraag meer', async ({ page }) => {
    await openApp(page);
    const open = await page.evaluate(() => machinesWithOpenQuestion().map(m => m.name));
    expect(open).not.toContain('Leg Curl');
  });

  test('een bestaande leg curl zonder stapel krijgt hem alsnog', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      delete ms.find(m => m.name === 'Leg Curl').stack;
      store.setMachines(ms);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const stack = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Leg Curl').stack);
    expect(stack).toHaveLength(14);
    expect(stack[stack.length - 1]).toBe(90);
  });

  test('het gewicht klikt nu op de echte platen', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Leg Curl');
    await expect(body.locator('.stack-row')).toHaveCount(1);
    await expect(body.locator('.weight-display')).toHaveValue('23');
    await body.locator('[data-act="inc"]').click();
    await expect(body.locator('.weight-display')).toHaveValue('29'); // volgende plaat, niet +1
  });
});

test.describe("Do's & don'ts weghalen", () => {
  test('selectiemodus toont vinkvakjes en verwijdert de aangevinkte regels', async ({ page }) => {
    await openApp(page);
    await openExercise(page, 'Seated Chest Press');
    await openDosDonts(page);
    const before = await page.evaluate(() =>
      machineExtraTips(store.machines().find(m => m.name === 'Seated Chest Press')).length);
    const card = page.locator('.machine-card.open .mc-body');
    await expect(card.locator('ul.dos-list input[type=checkbox]')).toHaveCount(0);
    await card.locator('.tip-pick-toggle').click();
    await page.waitForTimeout(250);
    // na het omschakelen staat het blok open met vinkvakjes ervoor
    const card2 = page.locator('.machine-card.open .mc-body');
    await expect(card2.locator('ul.dos-list input[type=checkbox]')).toHaveCount(before);
    await card2.locator('ul.dos-list input[type=checkbox]').first().check();
    await card2.locator('.tip-pick-del').click();
    await page.click('#modal-confirm');
    await page.waitForTimeout(250);
    const after = await page.evaluate(() =>
      machineExtraTips(store.machines().find(m => m.name === 'Seated Chest Press')).length);
    expect(after).toBe(before - 1);
  });

  test('zonder aanvinken verwijdert de knop niets', async ({ page }) => {
    await openApp(page);
    await openExercise(page, 'Seated Chest Press');
    await openDosDonts(page);
    const before = await page.evaluate(() =>
      machineMistakes(store.machines().find(m => m.name === 'Seated Chest Press')).length);
    await page.locator('.machine-card.open .tip-pick-toggle').click();
    await page.waitForTimeout(250);
    await page.locator('.machine-card.open .tip-pick-del').click();
    await page.waitForTimeout(250);
    await expect(page.locator('#modal.show')).toHaveCount(0);
    const after = await page.evaluate(() =>
      machineMistakes(store.machines().find(m => m.name === 'Seated Chest Press')).length);
    expect(after).toBe(before);
  });

  test('alles weghalen laat de lijst leeg — hij valt niet terug op de standaard', async ({ page }) => {
    await openApp(page);
    const left = await page.evaluate(() => {
      const ms = store.machines();
      const m = ms.find(x => x.name === 'Pulldown');
      const n = machineMistakes(m).length;
      removeMachineTipLines(m.id, 'donts', [...Array(n).keys()]);
      return machineMistakes(store.machines().find(x => x.id === m.id)).length;
    });
    expect(left).toBe(0);
  });

  test('standaardtekst terugzetten herstelt beide lijsten', async ({ page }) => {
    await openApp(page);
    const back = await page.evaluate(() => {
      const ms = store.machines();
      const m = ms.find(x => x.name === 'Pulldown');
      const was = machineMistakes(m).length;
      removeMachineTipLines(m.id, 'donts', [0]);
      const ms2 = store.machines();
      const t = ms2.find(x => x.id === m.id);
      delete t.tips; delete t.mistakes; delete t.dosEdited; delete t.dontsEdited;
      store.setMachines(ms2);
      return { was, now: machineMistakes(store.machines().find(x => x.id === m.id)).length };
    });
    expect(back.now).toBe(back.was);
  });

  test('wat je in de sessie weghaalt is ook op de Tips-pagina weg', async ({ page }) => {
    await openApp(page);
    const removed = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Pulldown');
      const first = machineExtraTips(m)[0];
      removeMachineTipLines(m.id, 'dos', [0]);
      return first;
    });
    await goto(page, 'tips');
    await page.evaluate(() => document.querySelectorAll('#tips-content details').forEach(d => d.open = true));
    const shown = await page.locator('#tips-content ul.dos-list li').allInnerTexts();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.map(t => t.trim())).not.toContain(removed.trim());
  });
});

test.describe('Neon-driehoekjes', () => {
  test("do's zijn neongroen en don'ts neonrood", async ({ page }) => {
    await openApp(page);
    await openExercise(page, 'Seated Chest Press');
    const cols = await page.evaluate(() => {
      const pick = sel => {
        const li = document.querySelector('.machine-card.open ' + sel + ' li');
        return li ? getComputedStyle(li, '::before').borderLeftColor : null;
      };
      return { dos: pick('ul.dos-list'), donts: pick('ul.donts-list') };
    });
    expect(cols.dos).toBe('rgb(57, 255, 20)');
    expect(cols.donts).toBe('rgb(255, 7, 58)');
  });
});

test.describe('Het gewicht gaat nooit meer vanzelf omlaag', () => {
  for (const feel of [1, 2]) {
    test(`gevoel ${feel} zet geen verlaging klaar, ook niet na afvinken`, async ({ page }) => {
      await openApp(page);
      const body = await openExercise(page, 'Seated Chest Press');
      const before = await page.evaluate(() =>
        store.machines().find(m => m.name === 'Seated Chest Press').lastWeight);
      await body.locator(`[data-feel="${feel}"]`).click();
      await page.waitForTimeout(150);
      await page.locator('.machine-card.open .done-btn').click();
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => {
        const m = store.machines().find(x => x.name === 'Seated Chest Press');
        return { nextUp: m.nextUp, weight: m.lastWeight };
      });
      expect(after.nextUp == null || after.nextUp.dir !== 'down').toBe(true);
      expect(after.weight).toBe(before);
    });
  }

  test('thuis stelt het doel ook niet meer vanzelf naar beneden bij', async ({ page }) => {
    await openApp(page);
    // hwLowerIfDarkRed bestaat niet meer; er is dus geen pad dat een doel verlaagt
    const gone = await page.evaluate(() => typeof window.hwLowerIfDarkRed === 'undefined');
    expect(gone).toBe(true);
  });
});

test.describe('Gewichtsvierkantje naast de oefeningnaam', () => {
  test('toont het gewicht in cijfers, zonder eenheid', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    const badge = page.locator('.machine-card', { hasText: 'Seated Chest Press' }).locator('.w-badge').first();
    await expect(badge).toHaveText('23');
    await expect(badge).not.toContainText('kg');
  });

  test('de rand krijgt de kleur van hoe zwaar het vorige keer voelde', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Seated Chest Press');
      store.setSessions([{ id: 'a', date: new Date(Date.now() - (7) * 864e5).toISOString().slice(0, 10),
        entries: [{ machineId: m.id, weight: 23, feeling: 1 }] }]);
      renderSession();
    });
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    const border = await page.locator('.machine-card', { hasText: 'Seated Chest Press' })
      .locator('.w-badge').first().evaluate(el => getComputedStyle(el).borderTopColor);
    expect(border).toBe('rgb(127, 29, 29)'); // donkerrood = veel te zwaar
  });

  test('zonder ingevuld gevoel blijft de rand neutraal en gestippeld', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    const badge = page.locator('.machine-card', { hasText: 'Seated Chest Press' }).locator('.w-badge').first();
    await expect(badge).toHaveClass(/none/);
    expect(await badge.evaluate(el => getComputedStyle(el).borderTopStyle)).toBe('dashed');
  });

  test('de rand is dik genoeg om af te lezen', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    const w = await page.locator('.w-badge').first().evaluate(el => parseFloat(getComputedStyle(el).borderTopWidth));
    expect(w).toBeGreaterThanOrEqual(3);
  });

  test('cardio-oefeningen hebben geen vierkantje', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    const n = await page.locator('.machine-card', { hasText: 'Warming-up' }).locator('.w-badge').count();
    expect(n).toBe(0);
  });
});

test.describe('Intensiteit op het samenvattingsbord', () => {
  test('donkerrood telt als 5, geel als 3 en donkergroen als 1', async ({ page }) => {
    await openApp(page);
    expect(await page.evaluate(() => intensityOf(1))).toBe(5);
    expect(await page.evaluate(() => intensityOf(3))).toBe(3);
    expect(await page.evaluate(() => intensityOf(5))).toBe(1);
    expect(await page.evaluate(() => intensityOf(null))).toBe(null);
  });

  test('het gemiddelde telt alleen oefeningen waar je een gevoel invulde', async ({ page }) => {
    await openApp(page);
    const it = await page.evaluate(() => sessionIntensity({ entries: [
      { feeling: 1 }, { feeling: 3 }, {}, { feeling: 5 },
    ] }));
    expect(it.n).toBe(3);
    expect(it.avg).toBeCloseTo(3, 5); // (5 + 3 + 1) / 3
  });

  test('het blok staat op het bord met cijfer, balk en kleur', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    // twee oefeningen afronden, allebei donkerrood
    for (let i = 0; i < 2; i++) {
      await page.locator('.machine-card:not(.done)').filter({ hasNot: page.locator('.chk') }).nth(1).locator('.mc-header').click();
      await page.waitForTimeout(250);
      const feel = page.locator('.machine-card.open [data-feel="1"]');
      if (await feel.count()) await feel.click();
      await page.waitForTimeout(150);
      await page.locator('.machine-card.open .done-btn').click();
      await page.waitForTimeout(300);
    }
    await page.click('#finish-session');
    await page.waitForTimeout(1200);
    const box = page.locator('#summary-content .si-box');
    await expect(box).toHaveCount(1);
    await expect(box.locator('.si-num')).toContainText('5,0');
    const col = await box.locator('.si-fill').evaluate(el => el.style.background);
    expect(col.replace(/\s/g, '')).toContain('rgb(127,29,29)'); // donkerrood
  });

  test('zonder ingevuld gevoel verschijnt het blok niet', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    await page.locator('.mc-header').nth(1).click();
    await page.waitForTimeout(250);
    await page.locator('.machine-card.open .done-btn').click();
    await page.waitForTimeout(300);
    await page.click('#finish-session');
    await page.waitForTimeout(1200);
    await expect(page.locator('#summary-content .si-box')).toHaveCount(0);
  });
});

test.describe('Zwaarder vinkt meteen af', () => {
  test('één tik noteert, vinkt af en klapt in', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('.act-up').click();
    await page.waitForTimeout(400);
    await expect(page.locator('.machine-card.open')).toHaveCount(0);
    const state = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Seated Chest Press');
      return { entries: currentSession.entries.length, dir: m.nextUp && m.nextUp.dir };
    });
    expect(state.entries).toBe(1);
    expect(state.dir).toBe('up');
  });

  test('nog een keer tikken haalt het vlaggetje eraf zonder af te vinken', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('.act-up').click();
    await page.waitForTimeout(400);
    // heropenen en het vlaggetje eraf halen
    await page.locator('.mc-header', { hasText: 'Seated Chest Press' }).first().click();
    await page.waitForTimeout(300);
    await expect(page.locator('.machine-card.open .act-up')).toHaveClass(/active/);
    await page.locator('.machine-card.open .act-up').click();
    await page.waitForTimeout(300);
    await expect(page.locator('.machine-card.open')).toHaveCount(1); // blijft open
    const dir = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Seated Chest Press');
      return m.nextUp && m.nextUp.dir;
    });
    expect(dir).toBeFalsy();
  });
});

test.describe('De coach houdt het kort', () => {
  test('sets en reps worden niet meer voorgelezen', async ({ page }) => {
    await openApp(page);
    const spoken = await page.evaluate(() => {
      const said = [];
      const orig = voiceCoach.speak;
      voiceCoach.speak = (t) => said.push(t);
      speakMachineSettings(store.machines()[1]);
      voiceCoach.speak = orig;
      return said.join(' ');
    });
    expect(spoken).toMatch(/Gewicht \d+ kilo/);
    expect(spoken).not.toMatch(/sets van/i);
  });
});

test.describe('Modals passen op een telefoon', () => {
  test('de zwaarder-vraag blijft binnen 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('[data-feel="5"]').click();
    await page.waitForTimeout(400);
    await expect(page.locator('#modal.show')).toHaveCount(1);
    const fit = await page.evaluate(() => {
      const modal = document.querySelector('#modal');
      const r = modal.getBoundingClientRect();
      const btns = [...modal.querySelectorAll('.modal-actions .btn')];
      return {
        modalOverflow: r.left < 0 || r.right > window.innerWidth,
        scrollX: modal.scrollWidth > modal.clientWidth + 1,
        btnOverflow: btns.some(b => b.scrollWidth > b.clientWidth + 1),
        btnOutside: btns.some(b => b.getBoundingClientRect().right > r.right + 1),
      };
    });
    expect(fit).toEqual({ modalOverflow: false, scrollX: false, btnOverflow: false, btnOutside: false });
  });
});

test.describe('Gevoelskleur in de grafieken', () => {
  test('de balk kleurt mee met het gemiddelde van de vijfpuntsschaal', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines().filter(m => !m.cardio);
      store.setSessions([1, 2].map((i) => ({
        id: 's' + i, date: new Date(Date.now() - (10 - i) * 864e5).toISOString().slice(0, 10),
        entries: ms.map(m => ({ machineId: m.id, weight: 40, feeling: i === 1 ? 1 : 5 })),
      })));
    });
    await goto(page, 'stats');
    await page.waitForTimeout(400);
    const bg = await page.locator('#total-chart-card .wave-bar').first().evaluate(el => el.style.background);
    expect(bg).toContain('rgb(127, 29, 29)'); // donkerrood = gevoel 1
    await expect(page.locator('.feel-legend')).toHaveCount(1);
  });

  test('feelColor mengt tussen twee stappen in plaats van af te ronden', async ({ page }) => {
    await openApp(page);
    expect(await page.evaluate(() => feelColor(3))).toBe('rgb(234,179,8)');
    expect(await page.evaluate(() => feelColor(1))).toBe('rgb(127,29,29)');
    const mid = await page.evaluate(() => feelColor(3.5));
    expect(mid).not.toBe(await page.evaluate(() => feelColor(3)));
    expect(mid).not.toBe(await page.evaluate(() => feelColor(4)));
    expect(await page.evaluate(() => feelColor(null))).toBe(null);
  });

  test('de PR-cel in de waffle krijgt de gevoelskleur als achtergrond', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const m = store.machines().find(x => !x.cardio);
      store.setSessions([
        { id: 'a', date: new Date(Date.now() - (9) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m.id, weight: 20, feeling: 3 }] },
        { id: 'b', date: new Date(Date.now() - (8) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m.id, weight: 40, feeling: 5 }] },
      ]);
    });
    await goto(page, 'stats');
    await page.waitForTimeout(300);
    const bg = await page.locator('#waffle-section .waffle-cell.pr').first().evaluate(el => el.style.background);
    expect(bg).toContain('rgb(22, 101, 52)'); // donkergroen = gevoel 5
  });

  test('zonder ingevuld gevoel blijft de standaardkleur staan', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await page.evaluate(() => {
      store.setSessions(store.sessions().map(s => ({
        ...s, entries: s.entries.map(e => { const c = { ...e }; delete c.feeling; return c; }),
      })));
    });
    await goto(page, 'stats');
    await page.waitForTimeout(400);
    const bg = await page.locator('#total-chart-card .wave-bar').first().evaluate(el => el.style.background);
    expect(bg).toBe('');
    await expect(page.locator('.feel-legend')).toHaveCount(0);
  });
});

test.describe('PR op Home = de zwaarste hele sessie', () => {
  test('gym telt alle gewichten van één sessie bij elkaar op', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const m = store.machines().filter(x => !x.cardio).slice(0, 3);
      store.setSessions([
        { id: 'a', date: new Date(Date.now() - (9) * 864e5).toISOString().slice(0, 10), entries: m.map(x => ({ machineId: x.id, weight: 30 })) }, // 90
        { id: 'b', date: new Date(Date.now() - (8) * 864e5).toISOString().slice(0, 10), entries: [{ machineId: m[0].id, weight: 80 }] },          // 80
      ]);
      renderHome();
    });
    await goto(page, 'home');
    const pr = await page.locator('.hero-row.row-gym .hero-count[data-jump="pr"] .hc-num').innerText();
    expect(pr).toBe('90');
  });

  test('thuis doet hetzelfde met de thuis-workouts', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      store.setHomeSessions([
        { date: new Date(Date.now() - (9) * 864e5).toISOString().slice(0, 10), entries: [{ exerciseName: 'a', value: 10, weight: 16 }, { exerciseName: 'b', value: 10, weight: 16 }] },
        { date: new Date(Date.now() - (8) * 864e5).toISOString().slice(0, 10), entries: [{ exerciseName: 'a', value: 10, weight: 20 }] },
      ]);
      renderHome();
    });
    await goto(page, 'home');
    const pr = await page.locator('.hero-row.row-home .hero-count[data-jump="pr"] .hc-num').innerText();
    expect(pr).toBe('32');
  });
});

test.describe("Hero's aan- en uitzetten", () => {
  test('een uitgezette hero verdwijnt van Home', async ({ page }) => {
    await openApp(page);
    await goto(page, 'settings');
    await page.locator('#hero-settings [data-hero="calf"]').uncheck();
    await goto(page, 'home');
    await expect(page.locator('.hero-row.row-calf')).toBeHidden();
    await expect(page.locator('.hero-row.row-gym')).toBeVisible();
  });

  test('de uitgezette hero komt terug als rustige knop onderaan', async ({ page }) => {
    await openApp(page);
    await goto(page, 'settings');
    await page.locator('#hero-settings [data-hero="gym"]').uncheck();
    await goto(page, 'home');
    await expect(page.locator('.hero-row.row-gym')).toBeHidden();
    await expect(page.locator('#open-gym')).toBeVisible();
    // en die knop start nog gewoon een sessie
    await page.locator('#open-gym').click();
    await page.waitForTimeout(300);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-session');
  });

  test('een aangezette hero laat zijn ghost-knop weer verdwijnen', async ({ page }) => {
    await openApp(page);
    await goto(page, 'home');
    await expect(page.locator('#open-calf')).toBeHidden();
    await expect(page.locator('#open-gym')).toBeHidden();
  });

  test('de keuze overleeft herladen', async ({ page }) => {
    await openApp(page);
    await goto(page, 'settings');
    await page.locator('#hero-settings [data-hero="push"]').uncheck();
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    await page.waitForTimeout(300);
    await expect(page.locator('.hero-row.row-push')).toBeHidden();
  });

  test('alles uit blijft werkbaar: geen fouten en Home rendert nog', async ({ page }) => {
    const errors = await openApp(page);
    await page.evaluate(() => {
      const p = store.prefs();
      Object.keys(p.heroes).forEach(k => p.heroes[k] = false);
      store.setPrefs(p);
      renderHome();
    });
    await goto(page, 'home');
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-home');
    await expect(page.locator('.hero-row:visible')).toHaveCount(0);
    await expect(page.locator('#home-last')).toBeVisible();
    // alle zeven de ingangen staan er nog, als rustige knop
    for (const id of ['open-gym', 'open-homeworkout', 'open-calf', 'open-squat', 'open-pushup', 'open-situp', 'open-swim']) {
      await expect(page.locator('#' + id)).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});

test.describe('Randvoorwaarden blijven staan', () => {
  test('de nieuwe blokken bevatten geen emoji of unicode-symbolen', async ({ page }) => {
    await openApp(page);
    await openExercise(page, OPEN_MACHINE);
    expect(await visibleGlyphs(page)).toEqual([]);
    await openDosDonts(page);
    await page.locator('.machine-card.open .tip-pick-toggle').click();
    await page.waitForTimeout(250);
    expect(await visibleGlyphs(page)).toEqual([]);
    await goto(page, 'settings');
    await page.evaluate(() => document.querySelectorAll('#machine-questions details').forEach(d => d.open = true));
    await page.waitForTimeout(150);
    expect(await visibleGlyphs(page)).toEqual([]);
  });

  test('de coach herhaalt met "I repeat" in plaats van "nog een keer"', async ({ page }) => {
    await openApp(page);
    const spoken = await page.evaluate(() => {
      const said = [];
      const orig = voiceCoach.speak;
      voiceCoach.speak = (t) => said.push(t);
      const c = store.coach(); c.speakSettingsTimes = 2; store.setCoach(c);
      speakMachineSettings(store.machines()[1]);
      voiceCoach.speak = orig;
      return said;
    });
    expect(spoken.some(t => /^I repeat\./.test(t))).toBe(true);
    expect(spoken.some(t => /nog een keer/i.test(t))).toBe(false);
  });
});

test.describe('Vier gekleurde actieknoppen naast elkaar', () => {
  const RGB = {
    back: 'rgb(18, 55, 158)',   // blauw
    up: 'rgb(168, 18, 92)',     // roze
    done: 'rgb(43, 10, 117)',   // paars
    skip: 'rgb(143, 21, 32)',   // rood
  };

  test('de rij staat naast elkaar en elke knop heeft zijn eigen kleur', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.act-row .act-btn')).toHaveCount(4);
    // alle vier op dezelfde hoogte = echt naast elkaar
    const tops = await body.locator('.act-row .act-btn').evaluateAll(
      els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().top)))]);
    expect(tops).toHaveLength(1);
    for (const [cls, rgb] of Object.entries(RGB)) {
      const bg = await body.locator('.act-' + cls).evaluate(el => getComputedStyle(el).backgroundImage);
      expect(bg).toContain(rgb);
    }
  });

  test('elke knop draagt zijn eigen icoon', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    const href = sel => body.locator(sel + ' use').getAttribute('href');
    expect(await href('.act-back')).toBe('#i-undo');
    expect(await href('.act-up')).toBe('#i-dumbbells');
    expect(await href('.act-done')).toBe('#i-save');
    expect(await href('.act-skip')).toBe('#i-hop');
  });

  test('de twee nieuwe iconen bestaan in de sprite', async ({ page }) => {
    await openApp(page);
    for (const id of ['i-dumbbells', 'i-hop']) {
      expect(await page.locator('symbol#' + id).count()).toBe(1);
    }
  });

  test('cardio heeft geen zwaarder-knop, dus drie kolommen', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Warming-up');
    await expect(body.locator('.act-row')).toHaveClass(/cols-3/);
    await expect(body.locator('.act-row .act-btn')).toHaveCount(3);
    await expect(body.locator('.act-up')).toHaveCount(0);
  });

  test('Terug klapt dicht en bewaart je gewicht', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('.weight-ctrl [data-act="inc"]').click();
    const shown = await body.locator('.weight-display').inputValue();
    await body.locator('.back-btn').click();
    await page.waitForTimeout(300);
    // kaart is dicht en de oefening is niet afgevinkt
    await expect(page.locator('.machine-card.open')).toHaveCount(0);
    const n = await page.evaluate(() => currentSession.entries.length);
    expect(n).toBe(0);
    // het gewicht is wel onthouden
    const kept = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').lastWeight);
    expect(String(kept)).toBe(shown);
  });

  test('Zwaarder wisselt tussen Zwaarder en Genoteerd', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.act-up .act-lbl')).toHaveText('Zwaarder');
    // één tik noteert én vinkt af, dus de kaart klapt dicht — heropenen om de stand te zien
    await body.locator('.act-up').click();
    await page.waitForTimeout(400);
    await page.locator('.mc-header', { hasText: 'Seated Chest Press' }).first().click();
    await page.waitForTimeout(300);
    const up = page.locator('.machine-card.open .act-up');
    await expect(up.locator('.act-lbl')).toHaveText('Genoteerd');
    await expect(up).toHaveClass(/active/);
    await up.click();
    await page.waitForTimeout(300);
    await expect(page.locator('.machine-card.open .act-up .act-lbl')).toHaveText('Zwaarder');
  });

  test('Klaar vinkt af en heet daarna Opslaan', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.act-done .act-lbl')).toHaveText('Klaar');
    await body.locator('.act-done').click();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => currentSession.entries.length)).toBe(1);
    await page.locator('.mc-header', { hasText: 'Seated Chest Press' }).first().click();
    await page.waitForTimeout(300);
    await expect(page.locator('.machine-card.open .act-done .act-lbl')).toHaveText('Opslaan');
    await expect(page.locator('.machine-card.open .undo-btn')).toHaveCount(1);
  });

  test('Overslaan haalt ook een al gezet vinkje weg', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('.act-done').click();
    await page.waitForTimeout(400);
    await page.locator('.mc-header', { hasText: 'Seated Chest Press' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.machine-card.open .act-skip').click();
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Seated Chest Press');
      return { entries: currentSession.entries.length, skipped: !!(currentSession.skipped || {})[m.id] };
    });
    expect(state.entries).toBe(0);
    expect(state.skipped).toBe(true);
  });

  test('de labels blijven binnen hun knop op 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    const overflow = await body.locator('.act-btn').evaluateAll(els => els
      .filter(e => {
        const l = e.querySelector('.act-lbl');
        return l && l.getBoundingClientRect().width > e.getBoundingClientRect().width - 4;
      })
      .map(e => e.querySelector('.act-lbl').textContent));
    expect(overflow).toEqual([]);
  });
});

/* ============================================================
   Feedbackronde 3
   ============================================================ */

const AGO = n => `new Date(Date.now() - ${n} * 864e5).toISOString().slice(0, 10)`;

test.describe('Single seated leg press', () => {
  test('staat in het schema op 41 kg, direct na de leg press', async ({ page }) => {
    await openApp(page);
    const info = await page.evaluate(() => {
      const ms = store.machines();
      const i = ms.findIndex(m => m.name === 'Single Seated Leg Press');
      return { i, prev: i > 0 ? ms[i - 1].name : null, w: ms[i] && ms[i].lastWeight, stack: ms[i] && ms[i].stack };
    });
    expect(info.prev).toBe('Seated Leg Press');
    expect(info.w).toBe(41);
    expect(info.stack).toContain(41);
  });

  test('heeft eigen do\'s en don\'ts', async ({ page }) => {
    await openApp(page);
    const n = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Single Seated Leg Press');
      return { dos: machineExtraTips(m).length, donts: machineMistakes(m).length };
    });
    expect(n.dos).toBeGreaterThan(0);
    expect(n.donts).toBeGreaterThan(0);
  });

  test('krijgt één gele sessie in de geschiedenis als je er al historie had', async ({ page }) => {
    await openApp(page);
    await page.evaluate(agoExpr => {
      // doe alsof de oefening nog niet bestond en er al een sessie was
      const ms = store.machines().filter(m => m.name !== 'Single Seated Leg Press');
      store.setMachines(ms);
      store.setSessions([{ id: 'oud', date: eval(agoExpr), entries: [{ machineId: ms[1].id, weight: 100 }] }]);
      const p = store.profile(); delete p.singleLegPress;
      localStorage.setItem('gymwave_profile', JSON.stringify(p));
    }, AGO(5));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const res = await page.evaluate(() => {
      const m = store.machines().find(x => x.name === 'Single Seated Leg Press');
      const e = store.sessions()[0].entries.find(x => x.machineId === m.id);
      return { feel: e && e.feeling, weight: e && e.weight, pr: historicalBest(m.id) };
    });
    expect(res.feel).toBe(3);   // geel
    expect(res.weight).toBe(41);
    expect(res.pr).toBe(41);
  });
});

test.describe('Warming-up en cooling-down zijn cardio', () => {
  test('geen gevoelsschaal en geen sets/reps', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    for (const n of ['Warming-up', 'Cooling-down']) {
      await page.locator('.mc-header', { hasText: n }).first().click();
      await page.waitForTimeout(300);
      const body = page.locator('.machine-card.open .mc-body');
      await expect(body.locator('[data-feel]')).toHaveCount(0);
      await expect(body.locator('[data-sr]')).toHaveCount(0);
      await page.locator('.mc-header', { hasText: n }).first().click();
      await page.waitForTimeout(200);
    }
  });

  test('een kwijtgeraakte cardio-vlag wordt hersteld', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.filter(m => m.name === 'Warming-up' || m.name === 'Cooling-down').forEach(m => { m.cardio = false; });
      store.setMachines(ms);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const flags = await page.evaluate(() =>
      store.machines().filter(m => /Warming-up|Cooling-down/.test(m.name)).map(m => m.cardio));
    expect(flags).toEqual([true, true]);
  });
});

test.describe('De app verzet je gewicht nooit zelf', () => {
  test('een zwaarder-advies vult het veld niet vooraf in', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      const m = ms.find(x => x.name === 'Seated Chest Press');
      m.nextUp = { from: 23, suggested: 29, dir: 'up', sid: null };
      store.setMachines(ms);
    });
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.weight-display')).toHaveValue('23'); // niet 29
    await expect(body.locator('.nextup-badge')).toHaveCount(1);      // advies staat er wel
  });

  test('de knop in het advies zet het gewicht pas als je hem indrukt', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.find(x => x.name === 'Seated Chest Press').nextUp = { from: 23, suggested: 29, dir: 'up', sid: null };
      store.setMachines(ms);
    });
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('.nextup-badge .apply-suggest').click();
    await page.waitForTimeout(250);
    await expect(page.locator('.machine-card.open .weight-display')).toHaveValue('29');
  });

  test('oude verlaag-adviezen worden opgeruimd', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.find(x => x.name === 'Pulldown').nextUp = { from: 43, suggested: 36, dir: 'down', sid: null };
      store.setMachines(ms);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const nu = await page.evaluate(() => store.machines().find(x => x.name === 'Pulldown').nextUp);
    expect(nu).toBeFalsy();
  });
});

test.describe('Voorstel na zeven keer minstens geel', () => {
  const seed = (page, feels) => page.evaluate(({ feels, agoExpr }) => {
    const m = store.machines().find(x => x.name === 'Seated Chest Press');
    store.setSessions(feels.map((f, i) => ({
      id: 's' + i, date: new Date(Date.now() - (feels.length - i) * 864e5).toISOString().slice(0, 10),
      entries: [{ machineId: m.id, weight: 23, feeling: f }],
    })));
  }, { feels, agoExpr: null });

  test('feelStreak telt alleen gevoelens van 3 of hoger, tot de reeks breekt', async ({ page }) => {
    await openApp(page);
    await seed(page, [3, 4, 5, 3, 3, 4, 3]);
    let n = await page.evaluate(() => feelStreak(store.machines().find(x => x.name === 'Seated Chest Press').id).n);
    expect(n).toBe(7);
    // terugtellend vanaf de nieuwste: 3, 4, 3 — daarna breekt de 2 de reeks
    await seed(page, [3, 4, 5, 2, 3, 4, 3]);
    n = await page.evaluate(() => feelStreak(store.machines().find(x => x.name === 'Seated Chest Press').id).n);
    expect(n).toBe(3);
  });

  test('bij zeven op rij staat het voorstel op de kaart', async ({ page }) => {
    await openApp(page);
    await seed(page, [3, 3, 3, 3, 3, 3, 3]);
    const body = await openExercise(page, 'Seated Chest Press');
    const badge = body.locator('.nextup-badge.streak');
    await expect(badge).toHaveCount(1);
    await expect(badge).toContainText('7');
    // en ook hier verzet de app niets uit zichzelf
    await expect(body.locator('.weight-display')).toHaveValue('23');
    await badge.locator('.apply-suggest').click();
    await page.waitForTimeout(250);
    await expect(page.locator('.machine-card.open .weight-display')).toHaveValue('29');
  });

  test('bij zes op rij nog niet', async ({ page }) => {
    await openApp(page);
    await seed(page, [3, 3, 3, 3, 3, 3]);
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.nextup-badge.streak')).toHaveCount(0);
  });
});

test.describe('Sets en reps zitten achter een uitklapper', () => {
  test('het blok is een details, net als de metronoom', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    const det = body.locator('details', { has: page.locator('.set-track') });
    await expect(det).toHaveCount(1);
    await expect(det.locator('summary')).toContainText('Sets & reps');
  });
});

test.describe('Doorscrollen na het invullen van de kleur', () => {
  test('de knoppenrij komt in beeld', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('[data-feel="3"]').click();
    await page.waitForTimeout(900);
    const vis = await page.locator('.machine-card.open .exercise-actions').evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    });
    expect(vis).toBe(true);
  });
});

test.describe('Records per oefening', () => {
  test('staan onderaan de Statistieken-tab, na de waffles', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    await page.waitForTimeout(500);
    await expect(page.locator('#records-section .rec-row').first()).toBeVisible();
    const order = await page.evaluate(() => {
      const ids = ['total-chart-card', 'waffle-section', 'records-section'];
      return ids.map(id => document.getElementById(id).getBoundingClientRect().top);
    });
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  test('elke oefening met historie krijgt een eigen rij, zwaarste eerst', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    await page.waitForTimeout(400);
    const vals = await page.locator('#records-section .rec-val').allInnerTexts();
    expect(vals.length).toBeGreaterThan(1);
    const nums = vals.map(v => parseFloat(v.replace(/[^\d.]/g, '')));
    expect(nums).toEqual([...nums].sort((a, b) => b - a));
  });
});

test.describe('Calf raises: één doel voor alle standen', () => {
  test('het doel blijft staan als je van been wisselt', async ({ page }) => {
    await openApp(page);
    await goto(page, 'thuis');
    for (let i = 0; i < 12; i++) await page.locator('#calf-goal-inc').click();
    await expect(page.locator('.calf-goal .cg-val')).toHaveText('12');
    await page.locator('[data-cm="R"]').click();
    await page.waitForTimeout(200);
    await expect(page.locator('.calf-goal .cg-val')).toHaveText('12');
    await page.locator('[data-cm="2"]').click();
    await page.waitForTimeout(200);
    await expect(page.locator('.calf-goal .cg-val')).toHaveText('12');
    expect(await page.evaluate(() => store.home().calfGoal)).toBe(12);
  });

  test('het doel krijgt een eigen markering in het rep-raster', async ({ page }) => {
    await openApp(page);
    await goto(page, 'thuis');
    for (let i = 0; i < 8; i++) await page.locator('#calf-goal-inc').click();
    await expect(page.locator('#calf-box .rep-dot.goal-mark')).toHaveCount(1);
    await expect(page.locator('#calf-box .rep-dot.goal-mark')).toHaveText('8');
  });

  test('het doel overleeft herladen', async ({ page }) => {
    await openApp(page);
    await goto(page, 'thuis');
    for (let i = 0; i < 5; i++) await page.locator('#calf-goal-inc').click();
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    await goto(page, 'thuis');
    await expect(page.locator('.calf-goal .cg-val')).toHaveText('5');
  });
});

test.describe('De coach spreekt "I repeat" Engels uit', () => {
  test('de herhaling wordt als Engels segment herkend', async ({ page }) => {
    await openApp(page);
    const segs = await page.evaluate(() => voiceCoach.segments('I repeat. Shoulder Press. Gewicht 14 kilo.'));
    expect(segs[0].text.toLowerCase()).toBe('i repeat');
    expect(segs[0].en).toBe(true);
  });

  test('speakMachineSettings zet de herhaling vooraan', async ({ page }) => {
    await openApp(page);
    const spoken = await page.evaluate(() => {
      const said = [];
      const orig = voiceCoach.speak;
      voiceCoach.speak = (t) => said.push(t);
      const c = store.coach(); c.speakSettingsTimes = 2; store.setCoach(c);
      speakMachineSettings(store.machines()[1]);
      voiceCoach.speak = orig;
      return said;
    });
    expect(spoken.some(t => /^I repeat\./.test(t))).toBe(true);
  });
});

/* ============================================================
   Feedbackronde: uitklapper dicht, één gewichtscijfer, ruimte
   onder het samenvattingsbord en sessies bijwerken
   ============================================================ */

test.describe('Sets & reps staat standaard ingeklapt', () => {
  test('de uitklapper is dicht als je een oefening opent', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    const det = body.locator('details', { has: page.locator('.set-track') });
    expect(await det.evaluate(el => el.open)).toBe(false);
    await expect(det.locator('summary')).toContainText('Sets & reps');
    await expect(body.locator('.set-dot').first()).toBeHidden();
  });

  test('hij blijft dicht als je al sets hebt afgetikt', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Chest Press');
    const det = body.locator('details', { has: page.locator('.set-track') });
    await det.locator('summary').click();
    await body.locator('.set-dot').first().click();
    await page.waitForTimeout(300);
    // dichtklappen en opnieuw openen: de uitklapper staat weer dicht, maar het
    // aantal afgetikte sets lees je op de samenvattingsregel af
    await page.locator('.machine-card.open .mc-header').click();
    await page.waitForTimeout(250);
    await page.locator('.mc-header', { hasText: 'Seated Chest Press' }).first().click();
    await page.waitForTimeout(250);
    const det2 = page.locator('.machine-card.open details', { has: page.locator('.set-track') });
    expect(await det2.evaluate(el => el.open)).toBe(false);
    await expect(det2.locator('summary')).toContainText('1 gedaan');
  });
});

test.describe('Het gewicht staat maar één keer als cijfer op de kaart', () => {
  test('alleen het readout-venster toont het getal', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Leg Press');
    await expect(body.locator('.wr-num')).toBeVisible();
    await expect(body.locator('.weight-display')).toHaveCount(1);
    await expect(body.locator('.weight-display')).toBeHidden();
    await expect(body.locator('.wcol')).toHaveCount(0);
  });

  test('min, plus en de slider blijven het gewicht bijstellen', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Seated Leg Press');
    const before = parseFloat(await body.locator('.wr-num').textContent());
    await body.locator('[data-act="inc"]').click();
    await page.waitForTimeout(150);
    const after = parseFloat(await body.locator('.wr-num').textContent());
    expect(after).toBeGreaterThan(before);
    expect(await body.locator('.weight-display').inputValue()).toBe(String(after));
    await body.locator('[data-act="dec"]').click();
    await page.waitForTimeout(150);
    expect(parseFloat(await body.locator('.wr-num').textContent())).toBe(before);
  });
});

test.describe('Het samenvattingsbord past binnen het scherm', () => {
  test('de knop onderin blijft vrij van de schermrand', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await page.evaluate(() => {
      startNewSession();
      currentSession.name = 'Een behoorlijk lange sessienaam voor de test';
      currentSession.entries = store.machines().filter(m => !m.cardio)
        .map(m => ({ machineId: m.id, weight: 45, sets: 3, reps: 12, setsDone: 3, feeling: 3 }));
      persistCurrent();
    });
    await page.evaluate(() => finishSession());
    await page.waitForTimeout(1300);
    await expect(page.locator('#summary-modal.show')).toHaveCount(1);
    const box = await page.evaluate(() => {
      const modal = document.querySelector('#summary-modal .modal');
      const btn = document.getElementById('summary-close');
      return { vh: innerHeight, top: modal.getBoundingClientRect().top,
        btnBottom: btn.getBoundingClientRect().bottom };
    });
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.btnBottom).toBeLessThanOrEqual(box.vh - 20);
    // de inhoud scrollt binnen het venster in plaats van eronder door te lopen
    expect(await page.locator('#summary-content')
      .evaluate(el => getComputedStyle(el).overflowY)).toBe('auto');
  });
});

test.describe('Lopende sessie weggooien', () => {
  test('de knop staat in de sessie en vraagt eerst om bevestiging', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    await page.click('#discard-session');
    await expect(page.locator('#modal.show')).toHaveCount(1);
    await page.click('#modal-cancel');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => !!currentSession)).toBe(true);
    await page.click('#discard-session');
    await page.click('#modal-confirm');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => currentSession)).toBe(null);
    expect(await page.evaluate(() => store.currentSession())).toBe(null);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-home');
  });

  test('afgeronde sessies blijven staan als je de lopende weggooit', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const before = await page.evaluate(() => store.sessions().length);
    await page.click('#enter-gym');
    await page.waitForTimeout(300);
    await page.click('#discard-session');
    await page.click('#modal-confirm');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => store.sessions().length)).toBe(before);
  });

  test('home biedt hem ook aan zolang er een sessie loopt', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.waitForTimeout(200);
    await goto(page, 'home');
    const btn = page.locator('#hero-extra button', { hasText: 'Lopende sessie weggooien' });
    await expect(btn).toHaveCount(1);
    await btn.click();
    await page.click('#modal-confirm');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => currentSession)).toBe(null);
    await expect(page.locator('#hero-extra button')).toHaveCount(0);
  });
});

test.describe('Afgeronde sessies bijwerken', () => {
  /** Zet Statistieken op een bereik waar alle geseede sessies in vallen. */
  async function openHistory(page) {
    await goto(page, 'stats');
    await page.evaluate(() => { statRange = '3month'; renderStats(); });
    await page.waitForTimeout(250);
    return page.locator('#history-section .session-row');
  }

  test('elke afgeronde sessie krijgt een regel met bewerken en wissen', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    expect(await rows.count()).toBe(5);
    // nieuwste bovenaan
    await expect(rows.first().locator('.sr-meta')).toContainText('10 oefeningen');
    await expect(rows.first().locator('.edit-session')).toHaveCount(1);
    await expect(rows.first().locator('.del-session')).toHaveCount(1);
  });

  test('gewicht, sets en reps aanpassen landt in de opslag', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    await rows.first().locator('.edit-session').click();
    await page.waitForTimeout(250);
    const form = page.locator('.session-edit');
    await form.locator('.se-name').fill('Bijgewerkte sessie');
    await form.locator('.se-weight').first().fill('99');
    await form.locator('.se-sets').first().fill('4');
    await form.locator('.se-reps').first().fill('8');
    await form.locator('.se-save').click();
    await page.waitForTimeout(400);
    const saved = await page.evaluate(() => {
      const s = store.sessions().slice().sort((a, b) => b.date.localeCompare(a.date))[0];
      return { name: s.name, e: s.entries[0] };
    });
    expect(saved.name).toBe('Bijgewerkte sessie');
    expect(saved.e.weight).toBe(99);
    expect(saved.e.sets).toBe(4);
    expect(saved.e.reps).toBe(8);
    // setsDone loopt mee omlaag, nooit meer dan het aantal sets
    expect(saved.e.setsDone == null || saved.e.setsDone <= 4).toBe(true);
  });

  test('annuleren laat de sessie ongemoeid', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    const before = await page.evaluate(() =>
      store.sessions().slice().sort((a, b) => b.date.localeCompare(a.date))[0].entries[0].weight);
    await rows.first().locator('.edit-session').click();
    await page.locator('.session-edit .se-weight').first().fill('5');
    await page.locator('.session-edit .se-cancel').click();
    await page.waitForTimeout(300);
    await expect(page.locator('.session-edit')).toHaveCount(0);
    const after = await page.evaluate(() =>
      store.sessions().slice().sort((a, b) => b.date.localeCompare(a.date))[0].entries[0].weight);
    expect(after).toBe(before);
  });

  test('een oefening uit een sessie halen kan', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    await rows.first().locator('.edit-session').click();
    await page.waitForTimeout(250);
    const n = await page.locator('.session-edit .se-entry').count();
    await page.locator('.session-edit .se-del').first().click();
    await page.waitForTimeout(250);
    expect(await page.locator('.session-edit .se-entry').count()).toBe(n - 1);
    await page.locator('.session-edit .se-save').click();
    await page.waitForTimeout(400);
    const left = await page.evaluate(() =>
      store.sessions().slice().sort((a, b) => b.date.localeCompare(a.date))[0].entries.length);
    expect(left).toBe(n - 1);
  });

  test('een hele sessie wissen verdwijnt uit de geschiedenis en de grafiek', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    const before = await page.evaluate(() => store.sessions().length);
    await rows.first().locator('.del-session').click();
    await expect(page.locator('#modal.show')).toHaveCount(1);
    await page.click('#modal-confirm');
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => store.sessions().length)).toBe(before - 1);
    expect(await page.locator('#history-section .session-row').count()).toBe(before - 1);
  });

  test('thuis-workouts zijn op dezelfde manier bij te werken', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    await page.evaluate(() => { statScope = 'thuis'; statRange = '3month'; renderStats(); });
    await page.waitForTimeout(250);
    await expect(page.locator('#stat-history-title')).toContainText('thuis-workouts');
    const rows = page.locator('#history-section .session-row');
    expect(await rows.count()).toBe(3);
    await rows.first().locator('.edit-session').click();
    await page.waitForTimeout(250);
    await page.locator('.session-edit .se-val').first().fill('42');
    await page.locator('.session-edit .se-save').click();
    await page.waitForTimeout(400);
    const v = await page.evaluate(() =>
      store.homeSessions().slice().sort((a, b) => b.date.localeCompare(a.date))[0].entries[0].value);
    expect(v).toBe(42);
  });

  test('het bewerkscherm past op 360 px en houdt de tap-targets op 44 px', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistory(page);
    await rows.first().locator('.edit-session').click();
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const over = [], small = [];
      document.querySelectorAll('#history-section *').forEach(el => {
        if (!el.offsetParent) return;
        const b = el.getBoundingClientRect();
        if (b.right > 361 || b.left < -1) over.push((el.id || el.className || el.tagName).toString().slice(0, 40));
        if (el.matches('button') && b.height && b.height < 43.5) {
          small.push((el.className || el.tagName).toString().slice(0, 40) + ' h=' + b.height.toFixed(1));
        }
      });
      return { w: document.documentElement.scrollWidth, over: [...new Set(over)], small: [...new Set(small)] };
    });
    expect(r.w).toBeLessThanOrEqual(360);
    expect(r.over, 'buiten 360 px: ' + r.over.join(' ; ')).toEqual([]);
    expect(r.small, 'te kleine knoppen: ' + r.small.join(' ; ')).toEqual([]);
  });
});

/* ============================================================
   Feedbackronde: cardio telt niet mee bij het gevoel, geschiedenis
   als één regel, en de schouders bij de kettlebell deadlift
   ============================================================ */

/** Vult de geschiedenis van één apparaat met gewichten en gevoelens. */
async function seedMachine(page, name, weights, feelings) {
  await page.evaluate(({ name, weights, feelings }) => {
    const t = store.machines().find(m => m.name === name);
    store.setSessions(weights.map((kg, i) => {
      const d = new Date(Date.now() - (weights.length - i) * 3 * 864e5);
      return {
        id: 'h' + i, name: 'Full body', date: d.toISOString().slice(0, 10), endedAt: d.toISOString(),
        entries: [{ machineId: t.id, weight: kg, sets: 3, reps: 20, setsDone: 3, feeling: feelings[i] }],
      };
    }));
  }, { name, weights, feelings });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.route === 'function');
}

test.describe('Warming-up en cooling-down tellen niet als ontbrekend gevoel', () => {
  /** Vinkt alles af; cardio zonder gevoel, de rest met het meegegeven gevoel. */
  async function finishAll(page, feelings) {
    await page.evaluate(f => {
      startNewSession();
      let i = 0;
      currentSession.entries = store.machines().map(m => m.cardio
        ? { machineId: m.id, weight: 0, settings: [] }
        : { machineId: m.id, weight: 40, settings: [], sets: 3, reps: 12, setsDone: 3, feeling: f[i++] });
      persistCurrent();
      finishSession();
    }, feelings);
    await page.waitForTimeout(1300);
    return page.locator('#summary-content .si-note');
  }

  test('met overal een gevoel staat er geen ontbrekend-melding', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const nCardio = await page.evaluate(() => store.machines().filter(m => m.cardio).length);
    expect(nCardio).toBeGreaterThan(0); // anders zegt deze test niets
    const note = await finishAll(page, Array(20).fill(3));
    await expect(note).not.toContainText('zonder gevoel');
    await expect(note).toContainText('gemiddeld over');
  });

  test('een oefening die je wél had kunnen invullen telt nog steeds mee', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const note = await finishAll(page, [null, ...Array(20).fill(3)]);
    await expect(note).toContainText('(1 zonder gevoel ingevuld)');
  });

  test('feelableEntries laat cardio buiten beschouwing', async ({ page }) => {
    await openApp(page);
    const n = await page.evaluate(() => {
      const ms = store.machines();
      const s = { entries: ms.map(m => ({ machineId: m.id, weight: 10, sets: m.cardio ? undefined : 3 })) };
      return { alles: ms.length, telt: feelableEntries(s).length, cardio: ms.filter(m => m.cardio).length };
    });
    expect(n.telt).toBe(n.alles - n.cardio);
  });
});

test.describe('Geschiedenis als één regel bovenaan de oefening', () => {
  test('staat bovenaan de kaart, zonder datums, nieuwste vooraan', async ({ page }) => {
    await openApp(page);
    await seedMachine(page, 'Seated Chest Press', [23, 18, 23, 29], [3, 4, 2, 1]);
    const body = await openExercise(page, 'Seated Chest Press');
    const strip = body.locator('.hist-strip');
    await expect(strip).toHaveCount(1);
    // eerste element in de kaart
    expect(await body.evaluate(el => el.firstElementChild.className)).toBe('hist-strip');
    // nieuwste vooraan: 29 was de laatste keer
    const cells = await strip.locator('.hs-w').allTextContents();
    expect(cells.map(t => t.trim())).toEqual(['29', '23', '18', '23']);
    // label met aantal en PR, geen datum in de regel
    await expect(strip.locator('.hs-lbl')).toHaveText('Vorige 4× · PR 29 kg');
    expect(await strip.textContent()).not.toMatch(/jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec/i);
    // de oude uitklapper met datumregels bestaat niet meer
    await expect(body.locator('.hist-row')).toHaveCount(0);
  });

  test('elke keer krijgt zijn gevoelskleur, records een bekertje', async ({ page }) => {
    await openApp(page);
    await seedMachine(page, 'Seated Chest Press', [23, 29], [1, 4]);
    const body = await openExercise(page, 'Seated Chest Press');
    const cells = body.locator('.hist-strip .hs-cell');
    await expect(cells).toHaveCount(2);
    // 29 is het record en staat vooraan
    await expect(cells.nth(0)).toHaveClass(/pr/);
    await expect(cells.nth(0).locator('svg use')).toHaveAttribute('href', '#i-trophy');
    await expect(cells.nth(1)).not.toHaveClass(/pr/);
    await expect(cells.nth(1).locator('svg')).toHaveCount(0);
    // kleuren komen uit de vijfpuntsschaal
    const kleuren = await cells.locator('.hs-dot').evaluateAll(els => els.map(e => e.style.background));
    expect(kleuren[0]).toBe('rgb(74, 222, 128)');  // gevoel 4
    expect(kleuren[1]).toBe('rgb(127, 29, 29)');   // gevoel 1
  });

  test('zonder ingevuld gevoel blijft het balkje neutraal', async ({ page }) => {
    await openApp(page);
    await seedMachine(page, 'Seated Chest Press', [23], [null]);
    const body = await openExercise(page, 'Seated Chest Press');
    expect(await body.locator('.hist-strip .hs-dot').evaluate(el => el.style.background)).toBe('');
  });

  test('veel keren blijven één regel en laten de pagina niet zijwaarts schuiven', async ({ page }) => {
    await openApp(page);
    await seedMachine(page, 'Seated Chest Press', Array.from({ length: 10 }, (_, i) => 20 + i), Array(10).fill(3));
    const body = await openExercise(page, 'Seated Chest Press');
    const r = await body.locator('.hist-strip .hs-row').evaluate(el => ({
      regels: new Set([...el.children].map(c => Math.round(c.getBoundingClientRect().top))).size,
      schuift: el.scrollWidth > el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
      pagina: document.documentElement.scrollWidth,
    }));
    expect(r.regels).toBe(1);          // echt één regel, geen tweede rij
    expect(r.schuift).toBe(true);      // en hij scrollt binnen zijn eigen kader
    expect(r.overflowX).toBe('auto');
    expect(r.pagina).toBeLessThanOrEqual(360);
  });

  test('cardio-oefeningen krijgen geen regel', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await page.click('#enter-gym');
    await page.locator('.mc-header', { hasText: 'Warming-up' }).first().click();
    await page.waitForTimeout(300);
    await expect(page.locator('.machine-card.open .hist-strip')).toHaveCount(0);
  });

  test('de lijstjes van de trackers en de winkel houden hun eigen opmaak', async ({ page }) => {
    // .hist-row is gedeeld: de oefeningkaart gebruikt hem niet meer, maar de
    // rep-trackers en de sterrenwinkel wel. Die opmaak mag niet meeverdwijnen.
    await openApp(page);
    await page.evaluate(() => {
      store.setPushups([3, 2, 1].map(d => ({
        date: new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), reps: 10 + d,
      })));
    });
    await goto(page, 'thuis');
    await page.evaluate(() => document.querySelectorAll('#pushup-box details').forEach(d => d.open = true));
    await page.waitForTimeout(250);
    const row = page.locator('#pushup-box .hist-row').first();
    await expect(row).toHaveCount(1);
    const css = await row.evaluate(el => {
      const cs = getComputedStyle(el);
      return { display: cs.display, justify: cs.justifyContent, datum: getComputedStyle(el.querySelector('.h-date')).color };
    });
    expect(css.display).toBe('flex');
    expect(css.justify).toBe('space-between');
    expect(css.datum).not.toBe('rgba(0, 0, 0, 0)');
  });
});

test.describe('Kettlebell deadlift: wat je met je schouders doet', () => {
  /** Do's en don'ts van één kettlebell-oefening uit het uitklapblok. */
  async function kbLists(page, naam) {
    await page.click('#enter-gym');
    await page.locator('.mc-header', { hasText: 'Kettlebell' }).first().click();
    await page.waitForTimeout(250);
    return page.evaluate(n => {
      const sub = [...document.querySelectorAll('.machine-card.open .sub')].find(x => x.textContent.includes(n));
      const out = { dos: [], donts: [] };
      let el = sub.nextElementSibling, bucket = null;
      while (el && !el.classList.contains('sub')) {
        if (el.classList.contains('dos-list')) bucket = 'dos';
        else if (el.classList.contains('donts-list')) bucket = 'donts';
        if (el.tagName === 'UL' && bucket) out[bucket] = [...el.querySelectorAll('li')].map(li => li.textContent);
        el = el.nextElementSibling;
      }
      return out;
    }, naam);
  }

  test('de do noemt schouders omlaag, naar achteren en oksels dicht', async ({ page }) => {
    await openApp(page);
    const { dos } = await kbLists(page, 'Kettlebell deadlift');
    const schouder = dos.find(d => /schouders/i.test(d) && /vast/i.test(d));
    expect(schouder, 'do over de schouders: ' + dos.join(' | ')).toBeTruthy();
    expect(schouder).toMatch(/omlaag|beneden/i);
    expect(schouder).toMatch(/naar achteren/i);
    expect(schouder).toMatch(/oksels/i);
    expect(schouder).toMatch(/schouderbladen/i);
  });

  test('de don\'ts waarschuwen voor rollende en opgetrokken schouders', async ({ page }) => {
    await openApp(page);
    const { donts } = await kbLists(page, 'Kettlebell deadlift');
    expect(donts.some(d => /naar voren.*rollen|rollen.*naar voren/i.test(d))).toBe(true);
    expect(donts.some(d => /optrekken.*oren|oren/i.test(d))).toBe(true);
  });

  test('het knie-advies blijft een heupscharnier, geen squat', async ({ page }) => {
    await openApp(page);
    const { dos, donts } = await kbLists(page, 'Kettlebell deadlift');
    expect(donts.some(d => /knie/i.test(d) && /squat/i.test(d))).toBe(true);
    expect(dos.some(d => /diep.*door de knie/i.test(d))).toBe(false);
  });

  test('de thuis-versie geeft hetzelfde schouderadvies', async ({ page }) => {
    await openApp(page);
    const ex = await page.evaluate(() => SNACK_POOL.find(s => s.name === 'Kettlebell deadlift'));
    expect(ex.tips.some(t => /schouders/i.test(t) && /oksels/i.test(t))).toBe(true);
    expect(ex.mistakes.some(m => /schouders.*rollen|rollen/i.test(m))).toBe(true);
  });
});

/* ============================================================
   Feedbackronde: reeks opnieuw tellen na een record, geen
   tegenstrijdig zwaarder-advies, scrollbare grafiek en het
   samenvattingsbord terug in Statistieken
   ============================================================ */

/** Zet één apparaat vol met sessies: gewicht + gevoel per keer, oudste eerst. */
async function seedExercise(page, naam, gewichten, gevoelens) {
  await page.evaluate(({ naam, gewichten, gevoelens }) => {
    const t = store.machines().find(m => m.name === naam);
    store.setSessions(gewichten.map((kg, i) => {
      const d = new Date(Date.now() - (gewichten.length - i) * 3 * 864e5);
      return {
        id: 'e' + i, name: 'Full body', date: d.toISOString().slice(0, 10), endedAt: d.toISOString(),
        entries: [{ machineId: t.id, weight: kg, sets: 3, reps: 12, setsDone: 3, feeling: gevoelens[i] }],
      };
    }));
  }, { naam, gewichten, gevoelens });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.route === 'function');
}

test.describe('Na een nieuw record telt de reeks opnieuw', () => {
  test('feelStreak begint bij het nieuwe gewicht', async ({ page }) => {
    await openApp(page);
    await seedExercise(page, 'Seated Leg Extension',
      [29, 29, 29, 29, 29, 29, 29, 29, 36], Array(9).fill(3));
    const st = await page.evaluate(() =>
      feelStreak(store.machines().find(m => m.name === 'Seated Leg Extension').id));
    expect(st.n).toBe(1);
    expect(st.weight).toBe(36);
  });

  test('het zwaarder-voorstel verdwijnt dus na dat record', async ({ page }) => {
    await openApp(page);
    await seedExercise(page, 'Seated Leg Extension',
      [29, 29, 29, 29, 29, 29, 29, 29, 36], Array(9).fill(3));
    const body = await openExercise(page, 'Seated Leg Extension');
    await expect(body.locator('.nextup-badge.streak')).toHaveCount(0);
  });

  test('zonder gewichtswissel telt de reeks gewoon door', async ({ page }) => {
    await openApp(page);
    await seedExercise(page, 'Seated Leg Extension', Array(8).fill(29), Array(8).fill(3));
    const st = await page.evaluate(() =>
      feelStreak(store.machines().find(m => m.name === 'Seated Leg Extension').id));
    expect(st.n).toBe(8);
    const body = await openExercise(page, 'Seated Leg Extension');
    await expect(body.locator('.nextup-badge.streak')).toHaveCount(1);
    await expect(body.locator('.nextup-badge.streak')).toContainText('op 29 kg');
  });
});

test.describe('Zwaarder-advies spreekt de gevoelskleur nooit tegen', () => {
  /** Noteert "zwaarder" op een apparaat, met een sessie-id uit het verleden. */
  async function noteerZwaarder(page, naam, van, naar) {
    await page.evaluate(({ naam, van, naar }) => {
      const ms = store.machines();
      const t = ms.find(m => m.name === naam);
      t.nextUp = { from: van, suggested: naar, dir: 'up', sid: 'oude-sessie' };
      store.setMachines(ms);
    }, { naam, van, naar });
  }

  test('een te zwaar bevonden poging haalt het advies weg bij het afvinken', async ({ page }) => {
    await openApp(page);
    await noteerZwaarder(page, 'Seated Chest Press', 23, 29);
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.nextup-badge').first()).toContainText('Vorige keer aangegeven');
    await body.locator('[data-feel="1"]').click();   // veel te zwaar
    await page.waitForTimeout(300);
    await body.locator('.done-btn').click();
    await page.waitForTimeout(400);
    const nu = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').nextUp);
    expect(nu).toBeFalsy();
  });

  test('het advies blijft staan als het juist te licht voelde', async ({ page }) => {
    await openApp(page);
    await noteerZwaarder(page, 'Seated Chest Press', 23, 29);
    const body = await openExercise(page, 'Seated Chest Press');
    await body.locator('[data-feel="3"]').click();   // precies goed
    await page.waitForTimeout(300);
    await body.locator('.done-btn').click();
    await page.waitForTimeout(400);
    const nu = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').nextUp);
    expect(nu).toBeTruthy();
  });

  test('een oud advies naast een rode laatste keer wordt niet getoond', async ({ page }) => {
    await openApp(page);
    // laatste keer voelde te zwaar; het advies stamt van dáárvoor
    await seedExercise(page, 'Seated Chest Press', [23, 23, 23], [3, 3, 2]);
    await page.evaluate(() => {
      const ms = store.machines();
      const t = ms.find(m => m.name === 'Seated Chest Press');
      t.nextUp = { from: 23, suggested: 29, dir: 'up', sid: 'oude-sessie' };
      store.setMachines(ms);
    });
    const body = await openExercise(page, 'Seated Chest Press');
    await expect(body.locator('.nextup-badge')).toHaveCount(0);
    // en ook geen pijltje op de dichtgeklapte kaart
    await expect(page.locator('.machine-card.open .mc-header .ico[href="#i-arrow"]')).toHaveCount(0);
  });

  test('migratie ruimt zulke oude vlaggen bij het opstarten op', async ({ page }) => {
    await openApp(page);
    await seedExercise(page, 'Seated Chest Press', [23, 23], [3, 1]);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.find(m => m.name === 'Seated Chest Press').nextUp = { from: 23, suggested: 29, dir: 'up', sid: 'oud' };
      store.setMachines(ms);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const nu = await page.evaluate(() =>
      store.machines().find(m => m.name === 'Seated Chest Press').nextUp);
    expect(nu).toBeFalsy();
  });
});

test.describe('De voortgangsgrafiek past en schuift', () => {
  /** Veel sessies, zodat de balken niet meer naast elkaar passen. */
  async function seedVeel(page, n) {
    await page.evaluate(count => {
      const ms = store.machines().filter(m => !m.cardio);
      store.setSessions(Array.from({ length: count }, (_, i) => {
        const d = new Date(Date.now() - (count - i) * 5 * 864e5);
        return { id: 'v' + i, name: 'Full body', date: d.toISOString().slice(0, 10), endedAt: d.toISOString(),
          entries: ms.map(m => ({ machineId: m.id, weight: 20 + i * 2, sets: 3, reps: 12, setsDone: 3, feeling: 3 })) };
      }));
    }, n);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    await goto(page, 'stats');
    await page.evaluate(() => { statRange = '3month'; renderStats(); });
    await page.waitForTimeout(600);
  }

  test('bij veel sessies schuift de grafiek zijwaarts, niet de pagina', async ({ page }) => {
    await openApp(page);
    await seedVeel(page, 14);
    const r = await page.evaluate(() => {
      const c = document.querySelector('#total-chart-card .wave-chart');
      return { schuift: c.scrollWidth > c.clientWidth, overflowX: getComputedStyle(c).overflowX,
        pagina: document.documentElement.scrollWidth };
    });
    expect(r.schuift).toBe(true);
    expect(r.overflowX).toBe('auto');
    expect(r.pagina).toBeLessThanOrEqual(360);
  });

  test('de nieuwste sessie staat meteen in beeld, helemaal rechts', async ({ page }) => {
    await openApp(page);
    await seedVeel(page, 14);
    const r = await page.evaluate(() => {
      const c = document.querySelector('#total-chart-card .wave-chart');
      const bars = [...c.querySelectorAll('.wave-bar')];
      const last = bars[bars.length - 1].getBoundingClientRect(), box = c.getBoundingClientRect();
      return { helemaalRechts: Math.round(c.scrollLeft) >= Math.round(c.scrollWidth - c.clientWidth) - 1,
        zichtbaar: last.left >= box.left - 1 && last.right <= box.right + 1,
        waarde: !!bars[bars.length - 1].querySelector('.bar-val') };
    });
    expect(r.helemaalRechts).toBe(true);
    expect(r.zichtbaar).toBe(true);
    expect(r.waarde).toBe(true);
  });

  test('de datums onder de balken blijven leesbaar', async ({ page }) => {
    await openApp(page);
    await seedVeel(page, 14);
    const r = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('#total-chart-card .wave-bar')];
      const zichtbaar = bars.map(b => b.querySelector('.bar-date'))
        .filter(d => d && d.style.display !== 'none')
        .map(d => d.getBoundingClientRect());
      let overlap = 0;
      for (let i = 1; i < zichtbaar.length; i++) if (zichtbaar[i].left < zichtbaar[i - 1].right) overlap++;
      const laatste = bars[bars.length - 1].querySelector('.bar-date');
      return { overlap, aantal: zichtbaar.length, laatsteStaatEr: laatste.style.display !== 'none' };
    });
    expect(r.overlap).toBe(0);
    expect(r.aantal).toBeGreaterThan(1);
    expect(r.laatsteStaatEr).toBe(true);   // de nieuwste datum staat er altijd
  });

  test('met weinig sessies vullen de balken de breedte gewoon', async ({ page }) => {
    await openApp(page);
    await seedVeel(page, 4);
    const r = await page.evaluate(() => {
      const c = document.querySelector('#total-chart-card .wave-chart');
      return { schuift: c.scrollWidth > c.clientWidth + 1,
        alleDatums: [...c.querySelectorAll('.bar-date')].every(d => d.style.display !== 'none') };
    });
    expect(r.schuift).toBe(false);
    expect(r.alleDatums).toBe(true);
  });
});

test.describe('Het samenvattingsbord is terug te zien in Statistieken', () => {
  async function openHistorie(page) {
    await goto(page, 'stats');
    await page.evaluate(() => { statRange = '3month'; renderStats(); });
    await page.waitForTimeout(250);
    return page.locator('#history-section .session-row');
  }

  test('elke sessie heeft een knop die het bord opent', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistorie(page);
    await expect(rows.first().locator('.board-session')).toHaveCount(1);
    await rows.first().locator('.board-session').click();
    await page.waitForTimeout(400);
    await expect(page.locator('#summary-modal.show')).toHaveCount(1);
    // hetzelfde bord: groot totaal, intensiteit en de stippellijnen met gemiddelden
    await expect(page.locator('#summary-content .ss-kg')).toHaveCount(1);
    await expect(page.locator('#summary-content .ss-line')).not.toHaveCount(0);
    await expect(page.locator('#summary-content .ss-legend')).toHaveCount(1);
  });

  test('terugkijken toont de sessienaam en een sluitknop, geen sterrenmelding', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistorie(page);
    await rows.first().locator('.board-session').click();
    await page.waitForTimeout(400);
    await expect(page.locator('#summary-modal h3')).toHaveText('Full body');
    await expect(page.locator('#summary-close')).toContainText('Sluiten');
    await expect(page.locator('#summary-content .inc-summary')).toHaveCount(0);
  });

  test('sluiten brengt je terug naar Statistieken, niet naar Home', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistorie(page);
    await rows.first().locator('.board-session').click();
    await page.waitForTimeout(400);
    await page.click('#summary-close');
    await page.waitForTimeout(300);
    await expect(page.locator('#summary-modal.show')).toHaveCount(0);
    await expect(page.locator('.view.active')).toHaveAttribute('id', 'view-stats');
  });

  test('"vorige sessie" is de sessie ervóór, ook bij een oudere sessie', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    const rows = await openHistorie(page);
    // rijen staan nieuwste eerst; pak de op één na oudste
    const n = await rows.count();
    await rows.nth(n - 2).locator('.board-session').click();
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const totals = store.sessions().slice()
        .sort((a, b) => (a.date + (a.endedAt || '')).localeCompare(b.date + (b.endedAt || '')))
        .map(s => Math.round((s.entries || []).reduce((x, e) => x + (parseFloat(e.weight) || 0), 0)));
      const rij = [...document.querySelectorAll('#summary-content .ss-legend .row')]
        .find(el => /Vorige sessie/.test(el.textContent));
      return { getoond: rij ? rij.textContent.match(/(\d+) kg/)[1] : null, verwacht: String(totals[0]) };
    });
    expect(r.getoond).toBe(r.verwacht);  // de oudste sessie is de voorganger van de op één na oudste
  });

  test('na het afronden heet de knop nog gewoon Naar Home', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await page.evaluate(() => {
      startNewSession();
      currentSession.entries = store.machines().filter(m => !m.cardio)
        .map(m => ({ machineId: m.id, weight: 40, settings: [], sets: 3, reps: 12, setsDone: 3, feeling: 3 }));
      persistCurrent();
      finishSession();
    });
    await page.waitForTimeout(1300);
    await expect(page.locator('#summary-modal h3')).toHaveText('Sessie afgerond!');
    await expect(page.locator('#summary-close')).toContainText('Naar Home');
  });
});

/* ============================================================
   Feedbackronde: versienummer, het bord vast bovenaan Statistieken
   en het intensiteitscijfer in de balken
   ============================================================ */

test.describe('Versienummer in de app', () => {
  test('staat onderaan Instellingen', async ({ page }) => {
    await openApp(page);
    await goto(page, 'settings');
    const el = page.locator('#app-version');
    await expect(el).toHaveCount(1);
    await expect(el).toBeVisible();
    await expect(el).toContainText('versie');
  });

  test('lokaal staat er "dev", zodat je ziet dat het niet de live versie is', async ({ page }) => {
    await openApp(page);
    expect(await page.evaluate(() => APP_VERSION)).toBe('dev');
  });

  test('de deploy-workflow stempelt de regel en controleert dat het lukte', async () => {
    const fs = require('fs'), path = require('path');
    const wf = fs.readFileSync(path.resolve(__dirname, '..', '.github', 'workflows', 'pages.yml'), 'utf8');
    expect(wf).toContain('Versie stempelen');
    expect(wf).toContain('APP_VERSION');
    expect(wf).toMatch(/grep -qxF/);     // controle dat de vervanging echt gebeurd is
    expect(wf).toMatch(/exit 1/);        // en dat de deploy faalt als dat niet zo is
    // de regel in index.html moet exact matchen met wat de sed zoekt
    const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
    expect(html.split('\n').filter(l => l === 'const APP_VERSION = "dev";').length).toBe(1);
  });
});

test.describe('Het bord van de laatste sessie staat bovenaan Statistieken', () => {
  test('vast in beeld, zonder ergens op te klikken', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    await page.waitForTimeout(400);
    const board = page.locator('#board-section .latest-board');
    await expect(board).toHaveCount(1);
    await expect(board).toBeVisible();
    // staat boven de totale voortgang
    const volgorde = await page.evaluate(() => {
      const b = document.getElementById('board-section');
      const t = document.getElementById('total-chart-card');
      return b.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING ? 'bord eerst' : 'chart eerst';
    });
    expect(volgorde).toBe('bord eerst');
    // met dezelfde onderdelen als het venster
    await expect(board.locator('.ss-kg')).toHaveCount(1);
    await expect(board.locator('.si-box')).toHaveCount(1);
    await expect(board.locator('.ss-line')).not.toHaveCount(0);
    await expect(board.locator('.ss-legend')).toHaveCount(1);
    await expect(board.locator('.inc-summary')).toHaveCount(0);
  });

  test('het is de nieuwste sessie, ook buiten het gekozen bereik', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    // week-filter laat de meeste sessies weg, maar "laatste" blijft de laatste
    await page.evaluate(() => { statRange = 'week'; renderStats(); });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const laatste = store.sessions().slice()
        .sort((a, b) => (a.date + (a.endedAt || '')).localeCompare(b.date + (b.endedAt || ''))).pop();
      const kg = Math.round((laatste.entries || []).reduce((s, e) => s + (parseFloat(e.weight) || 0), 0));
      return { getoond: document.querySelector('#board-section .ss-kg').textContent, verwacht: kg + ' kg' };
    });
    expect(r.getoond).toBe(r.verwacht);
  });

  test('bij de thuis-scope hoort de laatste thuis-workout', async ({ page }) => {
    await openApp(page);
    await seedHistory(page);
    await goto(page, 'stats');
    await page.evaluate(() => { statScope = 'thuis'; renderStats(); });
    await page.waitForTimeout(400);
    await expect(page.locator('#stat-board-title')).toContainText('thuis-workout');
    await expect(page.locator('#board-section .ss-kg')).toContainText('oefening');
  });

  test('zonder sessies staat er een nette lege melding', async ({ page }) => {
    await openApp(page);
    await goto(page, 'stats');
    await page.waitForTimeout(300);
    await expect(page.locator('#board-section .empty-state')).toHaveCount(1);
  });
});

test.describe('Intensiteitscijfer onderin de balken', () => {
  async function seedFeel(page, feels) {
    await page.evaluate(f => {
      const ms = store.machines().filter(m => !m.cardio);
      store.setSessions(f.map((v, i) => {
        const d = new Date(Date.now() - (f.length - i) * 5 * 864e5);
        return { id: 'i' + i, name: 'Full body', date: d.toISOString().slice(0, 10), endedAt: d.toISOString(),
          entries: ms.map(m => ({ machineId: m.id, weight: 30, sets: 3, reps: 12, setsDone: 3, feeling: v })) };
      }));
    }, feels);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    await goto(page, 'stats');
    await page.evaluate(() => { statRange = '3month'; renderStats(); });
    await page.waitForTimeout(600);
  }

  test('elke balk toont het intensiteitscijfer van die sessie', async ({ page }) => {
    await openApp(page);
    await seedFeel(page, [1, 3, 5]);
    const cijfers = await page.locator('#total-chart-card .wave-bar .bar-int').allTextContents();
    // intensiteit is de gevoelsschaal omgedraaid: gevoel 1 = intensiteit 5
    expect(cijfers).toEqual(['5,0', '3,0', '1,0']);
  });

  test('het cijfer past binnen de balk en overlapt de datum niet', async ({ page }) => {
    await openApp(page);
    await seedFeel(page, Array(12).fill(3));
    const r = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('#total-chart-card .wave-bar')];
      return bars.map(b => {
        const int = b.querySelector('.bar-int'), datum = b.querySelector('.bar-date');
        const ir = int.getBoundingClientRect(), br = b.getBoundingClientRect();
        return { past: int.scrollWidth <= int.clientWidth + 1,
          binnen: ir.left >= br.left - 1 && ir.right <= br.right + 1,
          bovenDatum: !datum || datum.style.display === 'none' || ir.bottom <= datum.getBoundingClientRect().top + 1 };
      });
    });
    r.forEach(x => { expect(x.past).toBe(true); expect(x.binnen).toBe(true); expect(x.bovenDatum).toBe(true); });
  });

  test('zonder ingevuld gevoel staat er geen cijfer', async ({ page }) => {
    await openApp(page);
    await seedFeel(page, [null, null]);
    await expect(page.locator('#total-chart-card .bar-int')).toHaveCount(0);
  });

  test('de legenda legt uit dat het cijfer de intensiteit is', async ({ page }) => {
    await openApp(page);
    await seedFeel(page, [2, 4]);
    await expect(page.locator('#total-chart-card .feel-legend .fl-lbl')).toContainText('intensiteit');
    await expect(page.locator('#total-chart-card .feel-legend .fl-lbl')).toContainText('Balkkleur');
  });
});

/* ============================================================
   Feedbackronde: zwaardere kettlebells (24, 28 en 32 kg)
   ============================================================ */

test.describe('De kettlebell loopt door tot 32 kg', () => {
  test('de stapel gaat in stappen van vier van 16 naar 32', async ({ page }) => {
    await openApp(page);
    const kb = await page.evaluate(() => store.machines().find(m => m.name === 'Kettlebell'));
    expect(kb.stack).toEqual([16, 20, 24, 28, 32]);
  });

  test('plus loopt de hele stapel af en stopt op 32', async ({ page }) => {
    await openApp(page);
    const body = await openExercise(page, 'Kettlebell');
    const w = body.locator('.weight-display');
    await expect(w).toHaveValue('16');
    for (const verwacht of ['20', '24', '28', '32', '32']) {
      await body.locator('[data-act="inc"]').click();
      await expect(w).toHaveValue(verwacht);
    }
    await expect(body.locator('.stack-label')).toHaveText('plaat 5 van 5');
  });

  test('vanaf 24 stelt de app 28 voor, daarna 32', async ({ page }) => {
    await openApp(page);
    const r = await page.evaluate(() => {
      const kb = store.machines().find(m => m.name === 'Kettlebell');
      return [suggestNextFor(kb, 24), suggestNextFor(kb, 28), suggestNextFor(kb, 32)];
    });
    expect(r).toEqual([28, 32, 32]);   // op de zwaarste bel blijft het 32
  });

  test('een bestaande stapel van 16 en 20 groeit bij het opstarten mee', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      const kb = ms.find(m => m.name === 'Kettlebell');
      kb.stack = [16, 20];
      kb.note = 'Vrije oefening met de kettlebell van 16 kg — bijvoorbeeld goblet squats.';
      store.setMachines(ms);
      const p = store.profile(); delete p.kbStack32; store.setProfile(p);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const kb = await page.evaluate(() => store.machines().find(m => m.name === 'Kettlebell'));
    expect(kb.stack).toEqual([16, 20, 24, 28, 32]);
    expect(kb.note).toContain('16 t/m 32 kg');
    expect(kb.note).not.toContain('van 16 kg');
  });

  test('een zelf aangepaste stapel blijft met rust gelaten', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const ms = store.machines();
      ms.find(m => m.name === 'Kettlebell').stack = [12, 16];
      store.setMachines(ms);
      const p = store.profile(); delete p.kbStack32; store.setProfile(p);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    const kb = await page.evaluate(() => store.machines().find(m => m.name === 'Kettlebell'));
    expect(kb.stack).toEqual([12, 16]);
  });

  test('thuis kent dezelfde bellen, kort weergegeven', async ({ page }) => {
    await openApp(page);
    const r = await page.evaluate(() => ({
      lijst: KETTLEBELL_WEIGHTS,
      tekst: kettlebellRangeText(),
      label: equipLabel("kettlebell"),
    }));
    expect(r.lijst).toEqual([16, 20, 24, 28, 32]);
    expect(r.tekst).toBe('16 t/m 32 kg');       // geen opsomming van vijf gewichten in een chip
    expect(r.label).toContain('16 t/m 32 kg');
  });
});

/* ============================================================
   Feedback dec 2026: audio-coach uit is echt stil, de kop van de
   sessie zonder naamveld en Garmin-knop, en na het openklikken van
   een oefening staan de kleurcodes onderin het scherm
   ============================================================ */

/** Telt piepjes (oscillators) en voorleesbeurten via de app-brug, zonder echt geluid. */
async function listenForSound(page) {
  await page.addInitScript(() => {
    window.__beeps = 0;
    window.__spoken = [];
    class FakeCtx {
      constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
      resume() {}
      createOscillator() { window.__beeps++; return { connect() {}, start() {}, stop() {}, frequency: {}, type: '' }; }
      createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    }
    window.AudioContext = FakeCtx;
    window.webkitAudioContext = FakeCtx;
    window.GymWaveNative = {
      speak: (t) => window.__spoken.push(t),
      stopSpeaking: () => {},
      keepScreenOn: () => {},
      saveFile: () => true,
    };
  });
}
const sound = page => page.evaluate(() => ({ beeps: window.__beeps, spoken: window.__spoken.slice() }));

test.describe('Audio-coach uit is echt stil', () => {
  test('staat standaard uit', async ({ page }) => {
    await openApp(page);
    expect(await page.evaluate(() => store.coach().enabled)).toBe(false);
    await page.click('#enter-gym');
    await expect(page.locator('#sess-coach-toggle')).toHaveClass(/off/);
  });

  test('geen piepjes en geen voorlezen bij openen, sets aftikken en de rusttimer', async ({ page }) => {
    await listenForSound(page);
    const errors = await openApp(page);
    // standen voorlezen bij openen stond aan: ook dat hoort stil te blijven
    await page.evaluate(() => { const c = store.coach(); c.speakSettings = true; store.setCoach(c); });
    await page.click('#enter-gym');
    await page.locator('.mc-header', { hasText: 'Seated Leg Press' }).first().click();
    await page.waitForTimeout(300);
    await page.evaluate(() => { document.querySelector('.machine-card.open details.inline-tip:has(.set-track)').open = true; });
    await page.locator('.machine-card.open .set-dot').first().click();
    await page.evaluate(() => { restTimer.left = 3; restTimer.finish(); beep(440); });
    await page.waitForTimeout(200);
    expect(await sound(page)).toEqual({ beeps: 0, spoken: [] });
    expect(errors).toEqual([]);
  });

  test('de metronoom tikt wel, want die zet je zelf aan', async ({ page }) => {
    await listenForSound(page);
    await openApp(page);
    await page.evaluate(() => { metronome.start(store.machines().find(m => !m.cardio)); });
    await page.waitForTimeout(300);
    await page.evaluate(() => metronome.stop());
    expect((await sound(page)).beeps).toBeGreaterThan(0);
  });

  test('weer aanzetten geeft weer geluid', async ({ page }) => {
    await listenForSound(page);
    await openApp(page);
    await page.click('#enter-gym');
    await page.click('#sess-coach-toggle');
    await page.evaluate(() => beep(440));
    const s = await sound(page);
    expect(s.beeps).toBe(1);
    expect(s.spoken.length).toBeGreaterThan(0);
  });

  test('een telefoon waar hij nog aan stond, krijgt hem één keer uit', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => localStorage.setItem('gymwave_coach', JSON.stringify({ enabled: true, intensity: 'beest' })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    expect(await page.evaluate(() => store.coach())).toMatchObject({ enabled: false, intensity: 'beest', offV1: true });
    // zelf weer aangezet blijft aan, ook na opnieuw opstarten
    await page.evaluate(() => toggleCoachFromHeader());
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.route === 'function');
    expect(await page.evaluate(() => store.coach().enabled)).toBe(true);
  });

  test('uitzetten in Instellingen zet ook de knop in de sessie om', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => toggleCoachFromHeader());
    await goto(page, 'settings');
    await expect(page.locator('#coach-toggle')).toContainText('AAN');
    await page.click('#coach-toggle');
    await expect(page.locator('#coach-toggle')).toContainText('UIT');
    await expect(page.locator('#sess-coach-toggle')).toHaveClass(/off/);
  });
});

test.describe('Kop van de sessie zonder naamveld en Garmin-knop', () => {
  test('gym en thuis: geen naamveld, geen Koppel Garmin', async ({ page }) => {
    const errors = await openApp(page);
    await page.click('#enter-gym');
    await expect(page.locator('#session-name')).toHaveCount(0);
    await expect(page.locator('#view-session')).not.toContainText('Koppel Garmin');
    await expect(page.locator('#hr-bar')).toBeHidden();
    await expect(page.locator('#sess-coach-toggle')).toBeVisible();
    await expect(page.locator('#sess-progress')).toBeVisible();
    await goto(page, 'homeworkout');
    await expect(page.locator('#hw-name')).toHaveCount(0);
    await expect(page.locator('#hw-progress')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('een sessie zonder naam krijgt bij afronden de datum als naam', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    await page.locator('.mc-header', { hasText: 'Seated Leg Press' }).first().click();
    await page.locator('.machine-card.open .done-btn').click();
    await page.waitForTimeout(300);
    await page.click('#finish-session');
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => store.sessions().slice(-1)[0]);
    expect(s.name).toMatch(/^Training /);
  });

  test('koppelen kan nog, bij Instellingen', async ({ page }) => {
    await openApp(page);
    await goto(page, 'settings');
    await expect(page.locator('#garmin-settings #hr-conn')).toContainText('Koppel Garmin');
    // gekoppeld: hartslag bovenin de sessie, en hier de knop om los te koppelen
    await page.evaluate(() => { garmin.connected = true; garmin.bpm = 120; renderHrBar(); });
    await expect(page.locator('#garmin-settings #hr-conn')).toContainText('Ontkoppel');
    await expect(page.locator('#hr-bar .hr-pill')).toHaveCount(1);
    await page.evaluate(() => { garmin.connected = false; garmin.bpm = 0; renderHrBar(); });
    await expect(page.locator('#garmin-settings #hr-conn')).toContainText('Koppel Garmin');
  });
});

test.describe('Na het openklikken staan de kleurcodes onderin het scherm', () => {
  // Samsung A52: 412 px breed; in de app blijft er ongeveer 846 px hoogte over
  test.use({ viewport: { width: 412, height: 846 } });

  const feelVsNav = page => page.evaluate(() => {
    const f = document.querySelector('.card.open .feel-row');
    const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
    return { gap: Math.round(nav.top - f.getBoundingClientRect().bottom), scrollY: Math.round(scrollY) };
  });

  test('gym: de gevoelsschaal sluit aan op de navigatiebalk', async ({ page }) => {
    await openApp(page);
    await page.click('#enter-gym');
    for (const name of ['Seated Leg Press', 'Leg Curl']) {
      await page.locator('.mc-header', { hasText: name }).first().click();
      await page.waitForTimeout(900);
      const r = await feelVsNav(page);
      expect(r.scrollY).toBeGreaterThan(0);
      expect(r.gap).toBeGreaterThanOrEqual(0);
      expect(r.gap).toBeLessThanOrEqual(20);
    }
  });

  test('thuis: zelfde, en de warming-up (zonder kleuren) springt niet', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => store.clearHomeWorkout());
    await goto(page, 'homeworkout');
    await page.locator('#hw-plan .hw-warm .mc-header').click();
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(0);
    await page.locator('#hw-plan .hw-card:not(.hw-warm) .mc-header').nth(1).click();
    await page.waitForTimeout(900);
    const r = await feelVsNav(page);
    expect(r.scrollY).toBeGreaterThan(0);
    expect(r.gap).toBeGreaterThanOrEqual(0);
    expect(r.gap).toBeLessThanOrEqual(20);
  });
});
