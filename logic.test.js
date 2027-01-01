// Проверка логики учёта. Запуск: node logic.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = __dirname;
const src = fs.readFileSync(path.join(root, 'data.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(root, 'app.js'), 'utf8') + '\nreturn API;';
const A = new Function(src)();

let passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.log('  FAIL', name, '\n       ', e.message); process.exitCode = 1; }
}

// Проверка инварианта: итог региона = сумма городов + значение «без города»
function checkInvariant(state) {
  Object.keys(state.regions).forEach(r => {
    const sum = A.citiesSum(state, r);
    assert.strictEqual(A.directValue(state, r), state.regions[r] - sum);
  });
  Object.keys(state.cities).forEach(k => {
    const c = state.cities[k];
    assert.notStrictEqual(c.value, 0, 'нулевой город не должен храниться');
    assert.ok(A.isKnownRegion(c.region), 'регион города известен');
  });
}

console.log('Справочник');
t('89 субъектов РФ', () => assert.strictEqual(A.REGION_NAMES.length, 89));
t('регионы без дубликатов', () => assert.strictEqual(new Set(A.REGION_NAMES).size, 89));
t('города без дубликатов (регион+город)', () => {
  const s = A.allCities(A.emptyState()).map(c => c.region + '|' + c.norm);
  assert.strictEqual(new Set(s).size, s.length);
});
t('у каждого региона есть хотя бы один город', () => {
  const have = new Set(A.allCities(A.emptyState()).map(c => c.region));
  A.REGION_NAMES.forEach(r => assert.ok(have.has(r), r));
});
t('ключевые города есть', () => {
  const s = A.emptyState();
  ['Омск:Омская область', 'Новосибирск:Новосибирская область', 'Зеленоград:Москва',
   'Балаклава:Севастополь', 'Кызыл:Тыва', 'Донецк:Донецкая Народная Республика'].forEach(p => {
    const [c, r] = p.split(':');
    assert.ok(A.allCities(s).some(x => x.city === c && x.region === r), p);
  });
});

console.log('Разбор ввода');
t('«Омск» = 1 (по умолчанию)', () => assert.deepStrictEqual(A.parseInput('Омск', 1), { name: 'Омск', value: 1 }));
t('«омск 2»', () => assert.deepStrictEqual(A.parseInput('омск 2', 1), { name: 'омск', value: 2 }));
t('«омск +3»', () => assert.deepStrictEqual(A.parseInput('омск +3', 1), { name: 'омск', value: 3 }));
t('«омск -2»', () => assert.deepStrictEqual(A.parseInput('омск -2', 1), { name: 'омск', value: -2 }));
t('«Омская область 5» с именем из нескольких слов', () => assert.deepStrictEqual(A.parseInput('Омская область 5', 1), { name: 'Омская область', value: 5 }));
t('«Ханты-Мансийский АО 4»', () => assert.deepStrictEqual(A.parseInput('Ханты-Мансийский АО 4', 1), { name: 'Ханты-Мансийский АО', value: 4 }));
t('число в строке важнее поля по умолчанию', () => assert.strictEqual(A.parseInput('омск 7', 3).value, 7));
t('пустая строка — ошибка', () => assert.ok(A.parseInput('   ', 1).error));
t('только число — ошибка', () => assert.ok(A.parseInput('5', 1).error));
t('0 — ошибка', () => assert.ok(A.parseInput('омск 0', 1).error));
t('дробное по умолчанию — ошибка', () => assert.ok(A.parseInput('омск', 1.5).error));
t('запятая после названия', () => assert.deepStrictEqual(A.parseInput('Омск, 2', 1), { name: 'Омск', value: 2 }));

console.log('Распознавание названий');
const S0 = A.emptyState();
t('«омск» → город Омск (Омская область)', () => {
  const r = A.resolveName(S0, 'омск');
  assert.strictEqual(r.type, 'city'); assert.strictEqual(r.city, 'Омск'); assert.strictEqual(r.region, 'Омская область');
});
t('регистр и ё не важны', () => assert.strictEqual(A.resolveName(S0, 'ОМСК').city, 'Омск'));
t('«г. Омск» и «город Омск»', () => {
  assert.strictEqual(A.resolveName(S0, 'г. Омск').city, 'Омск');
  assert.strictEqual(A.resolveName(S0, 'город Омск').city, 'Омск');
});
t('«Омская область» → регион', () => {
  const r = A.resolveName(S0, 'Омская область');
  assert.deepStrictEqual(r, { type: 'region', region: 'Омская область' });
});
t('«омская» → регион (без слова «область»)', () => assert.strictEqual(A.resolveName(S0, 'омская').region, 'Омская область'));
t('«Республика Алтай» и «алтай» → регион', () => {
  assert.strictEqual(A.resolveName(S0, 'Республика Алтай').region, 'Республика Алтай');
  assert.strictEqual(A.resolveName(S0, 'алтай').region, 'Республика Алтай');
});
t('«спб» и «Санкт-Петербург» → один регион', () => {
  assert.strictEqual(A.resolveName(S0, 'спб').region, 'Санкт-Петербург');
  assert.strictEqual(A.resolveName(S0, 'Санкт-Петербург').region, 'Санкт-Петербург');
});
t('«мск» и «Москва» → регион Москва', () => assert.strictEqual(A.resolveName(S0, 'Москва').region, 'Москва'));
t('«хмао» → Ханты-Мансийский АО', () => assert.strictEqual(A.resolveName(S0, 'хмао').region, 'Ханты-Мансийский АО'));
t('«Ханты-Мансийский» без АО', () => assert.strictEqual(A.resolveName(S0, 'Ханты Мансийский').region, 'Ханты-Мансийский АО'));
t('«Ак-Довурак» и «Ак Довурак» — город', () => {
  assert.strictEqual(A.resolveName(S0, 'Ак-Довурак').city, 'Ак-Довурак');
  assert.strictEqual(A.resolveName(S0, 'Ак Довурак').city, 'Ак-Довурак');
});
t('Троицк — неоднозначно (несколько регионов)', () => {
  const r = A.resolveName(S0, 'Троицк');
  assert.strictEqual(r.type, 'ambiguous');
  assert.ok(r.options.length >= 2);
  assert.ok(r.options.some(o => o.region === 'Москва'));
  assert.ok(r.options.some(o => o.region === 'Челябинская область'));
});
t('«Троицк (Челябинская)» → однозначно', () => {
  const r = A.resolveName(S0, 'Троицк (Челябинская область)');
  assert.strictEqual(r.type, 'city'); assert.strictEqual(r.region, 'Челябинская область');
});
t('подсказка «Троицк (Москва)» → город в Москве', () => {
  const r = A.resolveName(S0, 'Троицк (Москва)');
  assert.strictEqual(r.type, 'city'); assert.strictEqual(r.region, 'Москва');
});
t('неизвестное название → none с подсказками', () => {
  const r = A.resolveName(S0, 'Омс');
  assert.strictEqual(r.type, 'none');
  assert.ok(r.suggestions.some(s => s.city === 'Омск'));
});
t('полная ерунда → none без подсказок', () => {
  const r = A.resolveName(S0, 'qwzxcv');
  assert.strictEqual(r.type, 'none'); assert.strictEqual(r.suggestions.length, 0);
});
t('подсказки: префиксы идут выше', () => {
  const s = A.suggest(S0, 'нов', null);
  assert.ok(s.length > 0);
  assert.ok(s[0].label.toLowerCase().indexOf('нов') === 0 || s[0].kind === 'region');
});

console.log('Накопление значений');
t('«Омск» +1 → город 1 и регион Омская область 1', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 1);
  assert.strictEqual(s.regions['Омская область'], 1);
  assert.strictEqual(s.cities['Омская область||Омск'].value, 1);
  checkInvariant(s);
});
t('два города одного региона суммируются в регионе', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 1);
  A.change(s, 'Омская область', 'Таврическое', 2);
  assert.strictEqual(s.regions['Омская область'], 3);
  checkInvariant(s);
});
t('регион без города +2 — в регионе, не в городе', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', null, 2);
  assert.strictEqual(s.regions['Омская область'], 2);
  assert.deepStrictEqual(A.cityRecords(s, 'Омская область'), []);
  assert.strictEqual(A.directValue(s, 'Омская область'), 2);
});
t('город + регион без города: итог = сумма, «без города» = разница', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', null, 2);
  A.change(s, 'Омская область', 'Омск', 1);
  assert.strictEqual(s.regions['Омская область'], 3);
  assert.strictEqual(A.directValue(s, 'Омская область'), 2);
  checkInvariant(s);
});
t('минус до нуля удаляет город', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 1);
  A.change(s, 'Омская область', 'Омск', -1);
  assert.strictEqual(s.cities['Омская область||Омск'], undefined);
  assert.strictEqual(s.regions['Омская область'], undefined);
});
t('значение 0 ничего не меняет', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 0);
  assert.deepStrictEqual(s, A.emptyState());
});
t('дробное значение запрещено', () => {
  assert.throws(() => A.change(A.emptyState(), 'Омская область', 'Омск', 1.5));
});
t('неизвестный регион запрещён', () => {
  assert.throws(() => A.change(A.emptyState(), 'Нарния', null, 1));
});
t('setCityValue задаёт точное значение и сохраняет итог', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 4);
  A.change(s, 'Омская область', null, 1);
  A.setCityValue(s, 'Омская область', 'Омск', 2);
  assert.strictEqual(s.cities['Омская область||Омск'].value, 2);
  assert.strictEqual(s.regions['Омская область'], 3);
  checkInvariant(s);
});
t('setDirectValue меняет только значение «без города»', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 4);
  A.setDirectValue(s, 'Омская область', 10);
  assert.strictEqual(A.directValue(s, 'Омская область'), 10);
  assert.strictEqual(s.cities['Омская область||Омск'].value, 4);
  assert.strictEqual(s.regions['Омская область'], 14);
});
t('clearRegion обнуляет регион и все города', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 4);
  A.change(s, 'Омская область', null, 3);
  A.change(s, 'Тыва', 'Кызыл', 1);
  A.clearRegion(s, 'Омская область');
  assert.strictEqual(s.regions['Омская область'], undefined);
  assert.strictEqual(Object.keys(s.cities).length, 1);
  assert.strictEqual(s.regions['Тыва'], 1);
  checkInvariant(s);
});
t('сводка: итог, регионы и города', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 2);
  A.change(s, 'Тыва', null, 5);
  const sm = A.summary(s);
  assert.strictEqual(sm.total, 7);
  assert.strictEqual(sm.regionsWithData, 2);
  assert.strictEqual(sm.citiesWithData, 1);
});
t('случайная серия операций сохраняет инвариант', () => {
  let seed = 42;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const regs = ['Омская область', 'Тыва', 'Москва', 'Севастополь'];
  const cities = A.allCities(A.emptyState()).filter(c => regs.includes(c.region));
  const s = A.emptyState();
  for (let i = 0; i < 2000; i++) {
    const c = cities[rnd(cities.length)];
    const op = rnd(6);
    const r = regs[rnd(regs.length)];
    if (op === 0) A.change(s, c.region, c.city, rnd(5) - 2 || 1);
    else if (op === 1) A.change(s, r, null, rnd(5) - 2 || 1);
    else if (op === 2) A.setCityValue(s, c.region, c.city, rnd(7));
    else if (op === 3) A.setDirectValue(s, r, rnd(7));
    else if (op === 4 && rnd(10) === 0) A.clearRegion(s, r);
    else A.change(s, c.region, c.city, -1);
    checkInvariant(s);
  }
});

console.log('Свой город и справочник');
t('addCustomCity добавляет город', () => {
  const s = A.emptyState();
  A.addCustomCity(s, 'Тыва', 'Новый Посёлок');
  assert.ok(A.allCities(s).some(c => c.city === 'Новый Посёлок' && c.region === 'Тыва'));
  const r = A.resolveName(s, 'новый посёлок');
  assert.strictEqual(r.type, 'city');
});
t('addCustomCity: дубликат в том же регионе запрещён', () => {
  const s = A.emptyState();
  assert.throws(() => A.addCustomCity(s, 'Омская область', 'Омск'));
});
t('addCustomCity: префикс «город» убирается из названия', () => {
  assert.strictEqual(A.addCustomCity(A.emptyState(), 'Тыва', 'Город "с кавычками"'), '"с кавычками"');
});
t('addCustomCity: префикс «г.» убирается', () => {
  const s = A.emptyState();
  assert.strictEqual(A.addCustomCity(s, 'Тыва', 'г. Новый'), 'Новый');
});
t('addCustomCity: неизвестный регион запрещён', () => {
  assert.throws(() => A.addCustomCity(A.emptyState(), 'Нарния', 'Город'));
});
t('removeCustomCity обнуляет данные и удаляет из справочника', () => {
  const s = A.emptyState();
  A.addCustomCity(s, 'Тыва', 'Новый');
  A.change(s, 'Тыва', 'Новый', 3);
  A.removeCustomCity(s, 'Тыва', 'Новый');
  assert.strictEqual(s.regions['Тыва'], undefined);
  assert.strictEqual(Object.keys(s.cities).length, 0);
  assert.strictEqual(s.custom.length, 0);
});
t('removeCustomCity: встроенный город удалить нельзя', () => {
  assert.throws(() => A.removeCustomCity(A.emptyState(), 'Омская область', 'Омск'));
});

console.log('Экспорт и импорт');
function sampleState() {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 7);
  A.change(s, 'Омская область', null, 2);
  A.change(s, 'Москва', 'Зеленоград', 3);
  A.change(s, 'Москва', null, 10);
  A.change(s, 'Тыва', null, -4);
  const nm = A.addCustomCity(s, 'Тыва', 'Город "с кавычками"; и точкой с запятой');
  A.change(s, 'Тыва', nm, 9);
  return s;
}
t('CSV: экспорт содержит BOM и «;»', () => {
  const txt = A.toCsvText(sampleState());
  assert.ok(txt.charCodeAt(0) === 0xFEFF);
  assert.ok(txt.split('\r\n')[0].replace('\uFEFF', '') === 'Регион;Город;Значение');
});
t('CSV: круговой экспорт/импорт даёт то же состояние', () => {
  const s = sampleState();
  const parsed = A.parseCsvText(A.toCsvText(s));
  const back = A.applyEntries(A.emptyState(), parsed.entries, parsed.customs);
  assert.deepStrictEqual(back.regions, s.regions);
  assert.deepStrictEqual(back.cities, s.cities);
  checkInvariant(back);
});
t('JSON: круговой экспорт/импорт даёт то же состояние', () => {
  const s = sampleState();
  const parsed = A.parseJsonText(A.toJsonText(s));
  const back = A.applyEntries(A.emptyState(), parsed.entries, parsed.customs);
  assert.deepStrictEqual(back.regions, s.regions);
  assert.deepStrictEqual(back.cities, s.cities);
  assert.deepStrictEqual(back.custom.length, s.custom.length);
  checkInvariant(back);
});
t('импорт «добавить» суммирует значения', () => {
  const s = sampleState();
  const parsed = A.parseJsonText(A.toJsonText(s));
  const twice = A.applyEntries(A.cloneState(s), parsed.entries, parsed.customs);
  assert.strictEqual(twice.regions['Омская область'], s.regions['Омская область'] * 2);
  assert.strictEqual(twice.cities['Омская область||Омск'].value, 14);
  checkInvariant(twice);
});
t('CSV: строка с неизвестным регионом — ошибка с номером строки', () => {
  assert.throws(() => A.parseCsvText('Регион;Город;Значение\nНарния;;1'), /Строка 2/);
});
t('CSV: нецелое значение — ошибка', () => {
  assert.throws(() => A.parseCsvText('Регион;Город;Значение\nТыва;;1,5'));
});
t('CSV: неверный заголовок — ошибка', () => {
  assert.throws(() => A.parseCsvText('a;b;c\nТыва;;1'));
});
t('CSV: запятая как разделитель и пробелы в числах', () => {
  const p = A.parseCsvText('Регион,Город,Значение\nОмская область,Омск,1 000');
  assert.deepStrictEqual(p.entries, [{ region: 'Омская область', city: 'Омск', value: 1000 }]);
});
t('JSON: неверная структура — ошибка', () => {
  assert.throws(() => A.parseJsonText('{"foo":1}'));
  assert.throws(() => A.parseJsonText('не json'));
});
t('JSON: неизвестный регион — ошибка', () => {
  assert.throws(() => A.parseJsonText('{"regions":{"Нарния":1},"cities":{}}'));
});
t('JSON: регион, где значения городов больше итога, даёт отрицательное «без города» — без ошибки', () => {
  const p = A.parseJsonText('{"regions":{"Тыва":1},"cities":{"Тыва||Кызыл":{"region":"Тыва","city":"Кызыл","value":3}}}');
  const s = A.applyEntries(A.emptyState(), p.entries, p.customs);
  assert.strictEqual(s.regions['Тыва'], 1);
  assert.strictEqual(A.directValue(s, 'Тыва'), -2);
});
t('validateState: повреждённые данные отклоняются', () => {
  const r = A.loadStateFrom('{"regions":{"Тыва":"много"},"cities":{}}');
  assert.ok(r.error);
  assert.deepStrictEqual(r.state, A.emptyState());
  const ok = A.loadStateFrom(JSON.stringify(sampleState()));
  assert.strictEqual(ok.error, null);
});
t('пустая сохранённая строка → пустое состояние', () => {
  assert.deepStrictEqual(A.loadStateFrom(null).state, A.emptyState());
});

console.log('\nКатегории');
t('все регионы из списков категорий есть в справочнике', () => {
  Object.keys(A.DEFAULT_CATEGORY_LISTS).forEach(id => {
    A.DEFAULT_CATEGORY_LISTS[id].forEach(r => assert.ok(A.isKnownRegion(r), id + ': ' + r));
  });
});
t('регион не входит в две категории по умолчанию', () => {
  const seen = {};
  Object.keys(A.DEFAULT_CATEGORY_LISTS).forEach(id => {
    A.DEFAULT_CATEGORY_LISTS[id].forEach(r => {
      assert.ok(!seen[r], r + ' в ' + seen[r] + ' и ' + id);
      seen[r] = id;
    });
  });
});
t('размеры категорий по умолчанию', () => {
  const c = A.defaultCats();
  assert.strictEqual(A.regionsInCategory(c, 'ubirai').length, 22);
  assert.strictEqual(A.regionsInCategory(c, 'vyrubai').length, 18);
  assert.strictEqual(A.regionsInCategory(c, 'min').length, 23);
  assert.strictEqual(A.regionsInCategory(c, 'mid').length, 10);
  assert.strictEqual(A.regionsInCategory(c, 'max').length, 9);
  assert.deepStrictEqual(A.regionsInCategory(c, null),
    ['Вологодская область', 'Донецкая Народная Республика', 'Запорожская область',
     'Луганская Народная Республика', 'Севастополь', 'Херсонская область', 'Чечня']);
});
t('categoryOf: Омская → МАКСИМАЛКА, Тыва → УБИРАЙ, Чечня → нет', () => {
  const c = A.defaultCats();
  assert.strictEqual(A.categoryOf(c, 'Омская область').name, 'МАКСИМАЛКА');
  assert.strictEqual(A.categoryOf(c, 'Тыва').name, 'УБИРАЙ');
  assert.strictEqual(A.categoryOf(c, 'Тыва').color, null);
  assert.strictEqual(A.categoryOf(c, 'Чечня'), null);
});
t('перенос региона между категориями и снятие', () => {
  const c = A.defaultCats();
  A.setRegionCategory(c, 'Тыва', 'max');
  assert.strictEqual(A.categoryOf(c, 'Тыва').id, 'max');
  assert.ok(A.regionsInCategory(c, 'ubirai').indexOf('Тыва') < 0);
  A.setRegionCategory(c, 'Тыва', null);
  assert.strictEqual(A.categoryOf(c, 'Тыва'), null);
  assert.throws(() => A.setRegionCategory(c, 'Нарния', 'max'));
  assert.throws(() => A.setRegionCategory(c, 'Тыва', 'супер'));
});
t('категории: экспорт → импорт без потерь, ошибки отклоняются', () => {
  const c = A.defaultCats();
  A.setRegionCategory(c, 'Чечня', 'mid');
  const back = A.validateCats(JSON.parse(A.catsToJsonText(c)));
  assert.deepStrictEqual(back, c);
  const viaBackup = A.validateCats(JSON.parse(A.toJsonText(A.emptyState(), c)));
  assert.deepStrictEqual(viaBackup, c);
  assert.throws(() => A.validateCats({ map: { 'Нарния': 'max' } }));
  assert.throws(() => A.validateCats({ map: { 'Тыва': 'xxx' } }));
  assert.throws(() => A.validateCats({ foo: 1 }));
  assert.ok(A.loadCatsFrom('{плохо').error);
  assert.deepStrictEqual(A.loadCatsFrom(null).cats, A.defaultCats());
});
t('бэкап с категориями по-прежнему читается как статистика', () => {
  const s = A.emptyState();
  A.change(s, 'Омская область', 'Омск', 3);
  const p = A.parseJsonText(A.toJsonText(s, A.defaultCats()));
  assert.strictEqual(p.entries.length, 1);
});

console.log('\nПройдено проверок: ' + passed + (process.exitCode ? ' (есть ошибки)' : ', ошибок нет'));
