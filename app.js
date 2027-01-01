/* =====================================================================
   Учёт статистики по регионам и городам России.
   Часть 1 — логика (без DOM, её проверяют тесты в Node).
   Часть 2 — интерфейс (выполняется только в браузере).
   Данные хранятся в localStorage браузера.
   ===================================================================== */

var STORAGE_KEY = 'ru-region-stats-v1';
var MAX_HISTORY = 50;

/* Дополнительные варианты написания регионов (короткие названия, аббревиатуры). */
var REGION_ALIASES = {
  'Санкт-Петербург': ['спб', 'питер', 'петербург'],
  'Москва': ['мск'],
  'Ханты-Мансийский АО': ['хмао'],
  'Ямало-Ненецкий АО': ['ямао', 'янао'],
  'Еврейская АО': ['еао'],
  'Ненецкий АО': ['нао'],
  'Чукотский АО': ['чукотка'],
  'Кабардино-Балкария': ['кбр'],
  'Карачаево-Черкесия': ['кчр'],
  'Северная Осетия': ['осетия', 'северная осетия-алания', 'алания'],
  'Республика Алтай': ['горный алтай'],
  'Донецкая Народная Республика': ['днр', 'донецкая'],
  'Луганская Народная Республика': ['лнр', 'луганская'],
  'Запорожская область': ['запорожская'],
  'Херсонская область': ['херсонская']
};

/* ---------- Нормализация текста для поиска ---------- */

// Приводит строку к виду для сравнения: нижний регистр, ё→е, дефисы→пробелы, без знаков.
function normKey(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[-‐‑–—]/g, ' ')
    .replace(/[.,«»"'()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Убирает префиксы «г.», «город», «пгт», «рп» в начале названия.
function stripPrefix(s) {
  return String(s == null ? '' : s)
    .trim()
    .replace(/^(город|гор|г|пгт|рп)\.?\s+/i, '')
    .trim();
}

/* ---------- Справочники ---------- */

var REGION_NAMES = RU_REGIONS.slice();

function regionKeys(name) {
  var keys = [normKey(name)];
  var base = name.replace(/^Республика /, '').replace(/ (область|край|АО)$/, '');
  keys.push(normKey(base));
  (REGION_ALIASES[name] || []).forEach(function (a) { keys.push(normKey(a)); });
  return keys.filter(function (k, i, arr) { return k && arr.indexOf(k) === i; });
}

var REGION_INDEX = REGION_NAMES.map(function (r) {
  return { region: r, norm: normKey(r), keys: regionKeys(r) };
});

var CITY_BASE = RU_CITIES.map(function (p) {
  return { region: p[0], city: p[1], norm: normKey(p[1]), custom: false };
});

// Все города: встроенный справочник + добавленные вручную
function allCities(state) {
  var custom = ((state && state.custom) || []).map(function (c) {
    return { region: c.region, city: c.city, norm: normKey(c.city), custom: true };
  });
  return CITY_BASE.concat(custom);
}

function isKnownRegion(name) {
  return REGION_NAMES.indexOf(name) >= 0;
}

function isKnownCity(state, region, city) {
  var n = normKey(city);
  return allCities(state).some(function (c) { return c.region === region && c.norm === n; });
}

/* ---------- Разбор ввода ---------- */

/* Разбирает строку быстрого ввода: «Омск», «Омск 2», «омск +3», «омская область -1».
   Если число в строке не указано, берётся defaultValue. */
function parseInput(raw, defaultValue) {
  var t = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
  if (!t) return { error: 'Введите город или регион' };
  var value = defaultValue;
  var name = t;
  var m = t.match(/^(.*?)[\s,;:]*([+-]?\d+)$/);
  if (m) {
    if (m[1].trim() === '') return { error: 'Не хватает названия города или региона' };
    name = m[1].trim();
    value = parseInt(m[2], 10);
  }
  name = name.replace(/[,;:]+$/, '').trim();
  if (!name) return { error: 'Введите название' };
  if (!Number.isInteger(value)) return { error: 'Значение должно быть целым числом' };
  if (value === 0) return { error: 'Значение не может быть 0' };
  return { name: name, value: value };
}

/* Подсказки по введённому тексту (n — уже нормализованная строка). */
function suggest(state, n, regionHint) {
  if (!n) return [];
  var items = [];
  function rank(keys) {
    var best = -1;
    keys.forEach(function (k) {
      var r = -1;
      if (k.indexOf(n) === 0) r = 0;
      else if (k.indexOf(' ' + n) >= 0) r = 1;
      else if (k.indexOf(n) >= 0) r = 2;
      if (r >= 0 && (best < 0 || r < best)) best = r;
    });
    return best;
  }
  if (!regionHint) {
    REGION_INDEX.forEach(function (r) {
      var k = rank(r.keys);
      if (k >= 0) items.push({ kind: 'region', region: r.region, label: r.region, rank: k });
    });
  }
  allCities(state).forEach(function (c) {
    if (regionHint && normKey(c.region).indexOf(regionHint) < 0) return;
    var k = rank([c.norm]);
    if (k >= 0) items.push({ kind: 'city', region: c.region, city: c.city, label: c.city + ' (' + c.region + ')', rank: k });
  });
  items.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.label.localeCompare(b.label, 'ru');
  });
  return items.slice(0, 8);
}

/* Определяет, что именно введено: регион, город, неоднозначность или ничего. */
function resolveName(state, raw) {
  var text = stripPrefix(raw);
  var regionHint = null;
  var m = text.match(/^(.*?)\s*\((.*)\)\s*$/);   // формат «Троицк (Москва)» из подсказок
  if (m) {
    text = m[1];
    regionHint = normKey(m[2]);
  }
  var n = normKey(text);
  if (!n) return { type: 'none', suggestions: [] };

  if (!regionHint) {
    var rs = REGION_INDEX.filter(function (r) { return r.keys.indexOf(n) >= 0; });
    if (rs.length) return { type: 'region', region: rs[0].region };
  }

  var cs = allCities(state).filter(function (c) {
    return c.norm === n && (!regionHint || normKey(c.region).indexOf(regionHint) >= 0);
  });
  if (cs.length === 1) return { type: 'city', region: cs[0].region, city: cs[0].city };
  if (cs.length > 1) {
    return {
      type: 'ambiguous',
      options: cs.map(function (c) { return { region: c.region, city: c.city }; })
    };
  }
  return { type: 'none', name: n, suggestions: suggest(state, n, regionHint) };
}

/* ---------- Состояние и изменения ---------- */

function emptyState() {
  return { regions: {}, cities: {}, custom: [] };
}

function cloneState(s) {
  return JSON.parse(JSON.stringify(s));
}

function cityKey(region, city) {
  return region + '||' + city;
}

function cityRecords(state, region) {
  return Object.keys(state.cities)
    .map(function (k) { return state.cities[k]; })
    .filter(function (c) { return c.region === region; })
    .sort(function (a, b) { return a.city.localeCompare(b.city, 'ru'); });
}

function citiesSum(state, region) {
  return cityRecords(state, region).reduce(function (a, c) { return a + c.value; }, 0);
}

// Значение региона, которое введено без привязки к городу
function directValue(state, region) {
  return (state.regions[region] || 0) - citiesSum(state, region);
}

function regionHasData(state, region) {
  return (state.regions[region] || 0) !== 0 || cityRecords(state, region).length > 0;
}

/* Главная операция: прибавляет delta к региону (и к городу, если он указан).
   Итог региона всегда равен сумме его городов плюс значение «без города». */
function change(state, region, city, delta) {
  if (!Number.isInteger(delta)) throw new Error('Значение должно быть целым числом');
  if (!isKnownRegion(region)) throw new Error('Неизвестный регион: ' + region);
  if (delta === 0) return state;
  state.regions[region] = (state.regions[region] || 0) + delta;
  if (city) {
    var k = cityKey(region, city);
    var rec = state.cities[k];
    if (!rec) {
      rec = { region: region, city: city, value: 0 };
      state.cities[k] = rec;
    }
    rec.value += delta;
    if (rec.value === 0) delete state.cities[k];
  }
  if (state.regions[region] === 0 && cityRecords(state, region).length === 0) {
    delete state.regions[region];
  }
  return state;
}

// Установить значение города
function setCityValue(state, region, city, value) {
  var rec = state.cities[cityKey(region, city)];
  var cur = rec ? rec.value : 0;
  return change(state, region, city, value - cur);
}

// Установить значение «без города» для региона
function setDirectValue(state, region, value) {
  return change(state, region, null, value - directValue(state, region));
}

// Обнулить все данные региона (города и значение «без города»)
function clearRegion(state, region) {
  cityRecords(state, region).forEach(function (c) {
    change(state, region, c.city, -c.value);
  });
  var d = directValue(state, region);
  change(state, region, null, -d);
  delete state.regions[region];
  return state;
}

// Добавить город вручную в справочник
function addCustomCity(state, region, name) {
  if (!isKnownRegion(region)) throw new Error('Выберите регион из списка');
  var city = stripPrefix(name).replace(/\s+/g, ' ').trim();
  if (!city) throw new Error('Введите название города');
  if (city.length > 80) throw new Error('Слишком длинное название');
  var n = normKey(city);
  var exists = allCities(state).some(function (c) { return c.region === region && c.norm === n; });
  if (exists) throw new Error('Город «' + city + '» уже есть в регионе «' + region + '»');
  state.custom = state.custom || [];
  state.custom.push({ region: region, city: city });
  return city;
}

// Удалить город из справочника (его данные обнуляются)
function removeCustomCity(state, region, city) {
  var idx = (state.custom || []).findIndex(function (c) { return c.region === region && c.city === city; });
  if (idx < 0) throw new Error('Этот город не добавлен вручную');
  var rec = state.cities[cityKey(region, city)];
  if (rec) change(state, region, city, -rec.value);
  state.custom.splice(idx, 1);
  return state;
}

/* Применить список записей {region, city|null, value} (используется при импорте). */
function applyEntries(state, entries, customs) {
  (customs || []).forEach(function (c) {
    if (!isKnownRegion(c.region)) throw new Error('Неизвестный регион: ' + c.region);
    if (!isKnownCity(state, c.region, c.city)) addCustomCity(state, c.region, c.city);
  });
  entries.forEach(function (e) {
    if (!isKnownRegion(e.region)) throw new Error('Неизвестный регион: ' + e.region);
    if (e.city && !isKnownCity(state, e.region, e.city)) addCustomCity(state, e.region, e.city);
    change(state, e.region, e.city || null, e.value);
  });
  return state;
}

/* ---------- Итоги ---------- */

function summary(state) {
  var total = 0;
  var regionsWithData = 0;
  REGION_NAMES.forEach(function (r) {
    total += state.regions[r] || 0;
    if (regionHasData(state, r)) regionsWithData++;
  });
  return {
    total: total,
    regionsWithData: regionsWithData,
    citiesWithData: Object.keys(state.cities).length
  };
}

/* ---------- Экспорт / импорт ---------- */

function toJsonText(state, cats) {
  var out = {
    format: 'ru-region-stats',
    version: 1,
    exportedAt: new Date().toISOString(),
    state: { regions: state.regions, cities: state.cities, custom: state.custom || [] }
  };
  if (cats) out.categories = { map: cats.map };
  return JSON.stringify(out, null, 2);
}

function csvEscape(v) {
  var s = String(v);
  if (/[;"\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsvText(state) {
  var rows = [['Регион', 'Город', 'Значение']];
  REGION_NAMES.forEach(function (r) {
    if (!regionHasData(state, r)) return;
    var d = directValue(state, r);
    if (d !== 0) rows.push([r, '', d]);
    cityRecords(state, r).forEach(function (c) { rows.push([r, c.city, c.value]); });
  });
  return '\uFEFF' + rows.map(function (row) {
    return row.map(csvEscape).join(';');
  }).join('\r\n') + '\r\n';
}

// Разбор одной строки CSV с учётом кавычек
function splitCsvLine(line, d) {
  var out = [];
  var cur = '';
  var q = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { q = false; }
      } else cur += ch;
    } else if (ch === '"') {
      q = true;
    } else if (ch === d) {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function parseCsvText(text) {
  var src = String(text).replace(/^\uFEFF/, '');
  var lines = src.split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
  if (!lines.length) throw new Error('Файл пустой');
  var d = lines[0].indexOf(';') >= 0 ? ';' : ',';
  var header = splitCsvLine(lines[0], d).map(function (h) { return h.trim().toLowerCase(); });
  if (header[0] !== 'регион' || header[1] !== 'город' || header[2] !== 'значение') {
    throw new Error('В первой строке CSV должны быть колонки: Регион;Город;Значение');
  }
  var entries = [];
  for (var i = 1; i < lines.length; i++) {
    var cols = splitCsvLine(lines[i], d);
    var region = (cols[0] || '').trim();
    var city = (cols[1] || '').trim();
    var vs = (cols[2] || '').replace(/[\s\u00a0]/g, '');
    if (!region) throw new Error('Строка ' + (i + 1) + ': не указан регион');
    if (!/^[+-]?\d+$/.test(vs)) throw new Error('Строка ' + (i + 1) + ': значение должно быть целым числом');
    if (!isKnownRegion(region)) throw new Error('Строка ' + (i + 1) + ': неизвестный регион «' + region + '»');
    var value = parseInt(vs, 10);
    if (value !== 0) entries.push({ region: region, city: city || null, value: value });
  }
  return { entries: entries, customs: [] };
}

function parseJsonText(text) {
  var obj = JSON.parse(text);
  var st = obj && obj.state ? obj.state : obj;
  if (!st || typeof st !== 'object' || typeof st.regions !== 'object' || typeof st.cities !== 'object') {
    throw new Error('Неверный формат JSON: нет разделов regions и cities');
  }
  var entries = [];
  var customs = Array.isArray(st.custom) ? st.custom.slice() : [];
  Object.keys(st.cities).forEach(function (k) {
    var c = st.cities[k];
    if (!c || !isKnownRegion(c.region)) throw new Error('Неизвестный регион в городе: ' + (c && c.region));
    if (!Number.isInteger(c.value)) throw new Error('Значение города «' + c.city + '» не целое число');
    if (typeof c.city !== 'string' || !c.city.trim()) throw new Error('Пустое название города');
    entries.push({ region: c.region, city: c.city, value: c.value });
  });
  Object.keys(st.regions).forEach(function (r) {
    if (!isKnownRegion(r)) throw new Error('Неизвестный регион: ' + r);
    var total = st.regions[r];
    if (!Number.isInteger(total)) throw new Error('Значение региона «' + r + '» не целое число');
    var sum = entries.filter(function (e) { return e.region === r && e.city; })
      .reduce(function (a, e) { return a + e.value; }, 0);
    var direct = total - sum;
    if (direct !== 0) entries.push({ region: r, city: null, value: direct });
  });
  return { entries: entries, customs: customs };
}

/* ---------- Хранение ---------- */

function validateState(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Данные повреждены');
  if (!obj.regions || typeof obj.regions !== 'object') throw new Error('Нет раздела regions');
  if (!obj.cities || typeof obj.cities !== 'object') throw new Error('Нет раздела cities');
  Object.keys(obj.regions).forEach(function (r) {
    if (!Number.isInteger(obj.regions[r])) throw new Error('Некорректное значение региона ' + r);
  });
  Object.keys(obj.cities).forEach(function (k) {
    var c = obj.cities[k];
    if (!c || !Number.isInteger(c.value)) throw new Error('Некорректный город ' + k);
  });
  if (!Array.isArray(obj.custom)) obj.custom = [];
  return obj;
}

function loadStateFrom(raw) {
  if (!raw) return { state: emptyState(), error: null };
  try {
    return { state: validateState(JSON.parse(raw)), error: null };
  } catch (e) {
    return { state: emptyState(), error: e.message };
  }
}

/* ---------- Категории регионов ---------- */

var CATS_KEY = 'ru-region-cats-v1';

// Порядок важен: так категории идут в интерфейсе. «УБИРАЙ» — без цвета, отдельный блок.
var CATEGORIES = [
  { id: 'max',     name: 'МАКСИМАЛКА', color: '#12a150', desc: 'Зелёная' },
  { id: 'mid',     name: 'СРЕДНЯЯ',    color: '#f08c00', desc: 'Оранжевая' },
  { id: 'min',     name: 'МИНИМАЛКА',  color: '#8a94a6', desc: 'Серая' },
  { id: 'vyrubai', name: 'ВЫРУБАЙ',    color: '#e03131', desc: 'Красная' },
  { id: 'ubirai',  name: 'УБИРАЙ',     color: null,      desc: 'Без цвета' }
];

var DEFAULT_CATEGORY_LISTS = {
  ubirai: ['Хабаровский край', 'Приморский край', 'Калининградская область', 'Крым', 'Дагестан',
    'Кабардино-Балкария', 'Республика Алтай', 'Бурятия', 'Камчатский край', 'Забайкальский край',
    'Амурская область', 'Северная Осетия', 'Еврейская АО', 'Магаданская область', 'Якутия',
    'Сахалинская область', 'Чукотский АО', 'Ненецкий АО', 'Карачаево-Черкесия', 'Калмыкия',
    'Тыва', 'Псковская область'],
  vyrubai: ['Карелия', 'Коми', 'Мордовия', 'Новгородская область', 'Смоленская область',
    'Тульская область', 'Чувашия', 'Астраханская область', 'Костромская область',
    'Мурманская область', 'Ярославская область', 'Адыгея', 'Липецкая область', 'Марий Эл',
    'Тамбовская область', 'Тверская область', 'Ингушетия', 'Рязанская область'],
  min: ['Иркутская область', 'Красноярский край', 'Ивановская область', 'Брянская область',
    'Орловская область', 'Владимирская область', 'Ростовская область', 'Ставропольский край',
    'Ульяновская область', 'Удмуртия', 'Томская область', 'Архангельская область',
    'Кемеровская область', 'Алтайский край', 'Калужская область', 'Курская область',
    'Ленинградская область', 'Кировская область', 'Оренбургская область', 'Пензенская область',
    'Саратовская область', 'Хакасия', 'Курганская область'],
  mid: ['Краснодарский край', 'Нижегородская область', 'Башкортостан', 'Татарстан',
    'Новосибирская область', 'Самарская область', 'Пермский край', 'Воронежская область',
    'Белгородская область', 'Волгоградская область'],
  // Заполнено по присланному скриншоту «МАКСИМАЛКА»; можно менять во вкладке «Категории»
  max: ['Тюменская область', 'Ханты-Мансийский АО', 'Москва', 'Московская область',
    'Свердловская область', 'Ямало-Ненецкий АО', 'Санкт-Петербург', 'Челябинская область',
    'Омская область']
};

function getCategory(id) {
  for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i];
  return null;
}

// cats = { map: { 'Регион': 'id категории' } } — у региона не больше одной категории
function defaultCats() {
  var map = {};
  CATEGORIES.forEach(function (c) {
    (DEFAULT_CATEGORY_LISTS[c.id] || []).forEach(function (r) { map[r] = c.id; });
  });
  return { map: map };
}

function emptyCats() { return { map: {} }; }

function validateCats(obj) {
  var src = obj && obj.categories ? obj.categories : obj;
  if (!src || typeof src !== 'object' || !src.map || typeof src.map !== 'object' || Array.isArray(src.map)) {
    throw new Error('Неверный формат категорий');
  }
  var map = {};
  Object.keys(src.map).forEach(function (r) {
    var id = src.map[r];
    if (!isKnownRegion(r)) throw new Error('Неизвестный регион в категориях: ' + r);
    if (!getCategory(id)) throw new Error('Неизвестная категория: ' + id);
    map[r] = id;
  });
  return { map: map };
}

function categoryOf(cats, region) {
  return (cats && cats.map && getCategory(cats.map[region])) || null;
}

// Назначает категорию (id) или снимает её (null). Регион переносится из прежней категории.
function setRegionCategory(cats, region, id) {
  if (!isKnownRegion(region)) throw new Error('Неизвестный регион: ' + region);
  if (id == null || id === '') { delete cats.map[region]; return cats; }
  if (!getCategory(id)) throw new Error('Неизвестная категория: ' + id);
  cats.map[region] = id;
  return cats;
}

function regionsInCategory(cats, id) {
  return REGION_NAMES.filter(function (r) {
    return id == null ? !cats.map[r] : cats.map[r] === id;
  }).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
}

function loadCatsFrom(raw) {
  if (!raw) return { cats: defaultCats(), error: null };
  try { return { cats: validateCats(JSON.parse(raw)), error: null }; }
  catch (e) { return { cats: defaultCats(), error: e.message }; }
}

function catsToJsonText(cats) {
  return JSON.stringify({
    format: 'ru-region-categories', version: 1, exportedAt: new Date().toISOString(),
    names: CATEGORIES.reduce(function (o, c) { o[c.id] = c.name; return o; }, {}),
    categories: { map: cats.map }
  }, null, 2);
}

/* Экспорт для тестов и интерфейса */
var API = {
  normKey: normKey, stripPrefix: stripPrefix, parseInput: parseInput,
  resolveName: resolveName, suggest: suggest, change: change,
  setCityValue: setCityValue, setDirectValue: setDirectValue, clearRegion: clearRegion,
  addCustomCity: addCustomCity, removeCustomCity: removeCustomCity, applyEntries: applyEntries,
  summary: summary, toJsonText: toJsonText, toCsvText: toCsvText,
  parseCsvText: parseCsvText, parseJsonText: parseJsonText, emptyState: emptyState,
  cloneState: cloneState, directValue: directValue, citiesSum: citiesSum,
  cityRecords: cityRecords, regionHasData: regionHasData, loadStateFrom: loadStateFrom,
  validateState: validateState, allCities: allCities, isKnownRegion: isKnownRegion,
  REGION_NAMES: REGION_NAMES,
  CATEGORIES: CATEGORIES, DEFAULT_CATEGORY_LISTS: DEFAULT_CATEGORY_LISTS, getCategory: getCategory,
  defaultCats: defaultCats, emptyCats: emptyCats, validateCats: validateCats, categoryOf: categoryOf,
  setRegionCategory: setRegionCategory, regionsInCategory: regionsInCategory,
  loadCatsFrom: loadCatsFrom, catsToJsonText: catsToJsonText
};

/* =====================================================================
   Часть 2 — интерфейс
   ===================================================================== */
if (typeof document !== 'undefined' && document.getElementById('qName')) {
  (function initUi() {
    var $ = function (id) { return document.getElementById(id); };
    var collator = new Intl.Collator('ru');
    var history = [];
    var openRegions = {};
    var pendingState = null;      // выбор варианта при неоднозначности / новом городе
    var suggestItems = [];
    var suggestIndex = -1;
    var catHistory = [];
    var catQuery = '';
    var catFoundRegion = null;
    var loadedCats = (function () {
      var raw = null;
      try { raw = localStorage.getItem(CATS_KEY); } catch (e) { /* нет доступа */ }
      return loadCatsFrom(raw);
    })();
    var cats = loadedCats.cats;

    var loaded = loadStateFrom(safeGet());
    var state = loaded.state;
    if (loaded.error) {
      safeSet(STORAGE_KEY + '-backup-' + Date.now(), localStorage.getItem(STORAGE_KEY));
      toast('Сохранённые данные повреждены. Копия сохранена, начат новый учёт.');
      state = emptyState();
      save();
    }
    if (loadedCats.error) {
      setTimeout(function () { toast('Категории повреждены, восстановлены исходные списки'); }, 50);
    }

    function safeGet() {
      try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
    }
    function safeSet(k, v) {
      try { if (v != null) localStorage.setItem(k, v); } catch (e) { /* нет места */ }
    }
    function save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (e) {
        toast('Не удалось сохранить данные в браузере: ' + e.message);
      }
    }

    function esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function fmt(n) { return Number(n).toLocaleString('ru-RU'); }
    function sign(n) { return (n > 0 ? '+' : '') + fmt(n); }
    function cls(n) { return n < 0 ? 'neg' : (n > 0 ? 'pos' : 'zero'); }

    var toastTimer = null;
    function toast(msg) {
      var t = $('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
    }

    // Сохранить новое состояние с возможностью отмены
    function commit(next, msg) {
      history.push(JSON.stringify(state));
      if (history.length > MAX_HISTORY) history.shift();
      state = next;
      save();
      render();
      if (msg) toast(msg);
    }

    function attempt(fn, okMsg) {
      try {
        var next = cloneState(state);
        fn(next);
        commit(next, okMsg);
        return true;
      } catch (e) {
        toast(e.message);
        return false;
      }
    }

    /* ---------- Быстрый ввод ---------- */

    function fillRegionSelect(sel, selected) {
      var html = '';
      REGION_NAMES.slice().sort(collator.compare).forEach(function (r) {
        html += '<option value="' + esc(r) + '"' + (r === selected ? ' selected' : '') + '>' + esc(r) + '</option>';
      });
      sel.innerHTML = html;
    }

    function parsedFromForm() {
      var def = Number($('qValue').value);
      if (!Number.isInteger(def) || def === 0) def = 1;
      return parseInput($('qName').value, def);
    }

    function updatePreview() {
      var box = $('qPreview');
      var p = parsedFromForm();
      var items = [];
      suggestItems = [];
      suggestIndex = -1;
      paintCat(box, null, 'preview');
      if (p.error) {
        box.innerHTML = '<span class="muted">' + esc($('qName').value.trim() ? p.error : 'Начните вводить название: город или регион') + '</span>';
        $('suggest').classList.add('hidden');
        return;
      }
      var res = resolveName(state, p.name);
      if (res.type === 'region') {
        paintCat(box, res.region, 'preview');
        box.innerHTML = catBadge(res.region) + ' Регион <b>' + esc(res.region) + '</b>: <span class="' + cls(p.value) + '">' + sign(p.value) + '</span>';
      } else if (res.type === 'city') {
        paintCat(box, res.region, 'preview');
        box.innerHTML = catBadge(res.region) + ' Город <b>' + esc(res.city) + '</b> (' + esc(res.region) + '): <span class="' + cls(p.value) + '">' + sign(p.value) +
          '</span> и регион: <span class="' + cls(p.value) + '">' + sign(p.value) + '</span>';
      } else if (res.type === 'ambiguous') {
        box.innerHTML = '<span class="muted">Такое название есть в нескольких регионах. Нажмите «Добавить» и выберите нужный вариант:</span> ' +
          res.options.map(function (o) { return esc(o.region) + ' ' + catBadge(o.region, true); }).join(' · ');
      } else {
        box.innerHTML = '<span class="warn">«' + esc(p.name) + '» не найден в справочнике. Нажмите «Добавить», чтобы выбрать регион и создать город.</span>';
      }
      suggestItems = suggest(state, normKey(stripPrefix(p.name)), null);
      renderSuggest();
    }

    function hideSuggest() {
      suggestItems = [];
      suggestIndex = -1;
      $('suggest').classList.add('hidden');
    }

    function renderSuggest() {
      var box = $('suggest');
      if (!suggestItems.length || !$('qName').value.trim()) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      box.innerHTML = suggestItems.map(function (it, i) {
        return '<div class="sg' + (i === suggestIndex ? ' active' : '') + '" data-i="' + i + '">' +
          '<span>' + esc(it.kind === 'city' ? it.city : it.region) + '</span>' +
          '<small>' + (it.kind === 'city' ? esc(it.region) : 'регион') + ' ' + catBadge(it.region, true) + '</small></div>';
      }).join('');
      box.classList.remove('hidden');
    }

    function pickSuggestion(i) {
      var it = suggestItems[i];
      if (!it) return;
      var v = $('qName').value.trim();
      var m = v.match(/^(.*?)[\s,;:]*([+-]?\d+)$/);
      var numPart = m && m[1].trim() ? ' ' + m[2] : '';
      $('qName').value = (it.kind === 'city' ? it.label : it.region) + numPart;
      hidePending();
      updatePreview();
      $('qName').focus();
    }

    function hidePending() {
      pendingState = null;
      var b = $('qPending');
      b.classList.add('hidden');
      b.innerHTML = '';
    }

    // Добавляет значение городу (и его региону) либо только региону
    function addRecord(region, city, value) {
      var msg = city
        ? 'Добавлено: ' + city + ' (' + region + ') ' + sign(value) + ', регион ' + region + ' ' + sign(value)
        : 'Добавлено: регион ' + region + ' ' + sign(value);
      msg += catSuffix(region);
      return attempt(function (s) {
        change(s, region, city || null, value);
      }, msg);
    }

    function quickSubmit() {
      hideSuggest();
      var p = parsedFromForm();
      if (p.error) { toast(p.error); return; }
      var res = resolveName(state, p.name);
      if (res.type === 'region') {
        if (addRecord(res.region, null, p.value)) afterQuick();
      } else if (res.type === 'city') {
        if (addRecord(res.region, res.city, p.value)) afterQuick();
      } else if (res.type === 'ambiguous') {
        showPending({ kind: 'ambiguous', value: p.value, options: res.options });
      } else {
        showPending({ kind: 'none', value: p.value, name: stripPrefix(p.name), suggestions: res.suggestions });
      }
    }

    function afterQuick() {
      $('qName').value = '';
      updatePreview();
      hidePending();
      $('qName').focus();
    }

    function showPending(data) {
      pendingState = data;
      hideSuggest();
      var box = $('qPending');
      var html = '';
      if (data.kind === 'ambiguous') {
        html += '<p>Найдено несколько городов с таким названием. Выберите нужный (<b>' + sign(data.value) + '</b>):</p><div class="row wrap">';
        data.options.forEach(function (o, i) {
          html += '<button class="opt" data-pend="amb" data-i="' + i + '">' + esc(o.city) + ' — ' + esc(o.region) + ' ' + catBadge(o.region, true) + '</button>';
        });
        html += '</div>';
      } else {
        html += '<p>«' + esc(data.name) + '» нет в справочнике. Можно создать новый город в выбранном регионе или добавить значение только в регион (<b>' + sign(data.value) + '</b>).</p>';
        html += '<div class="row wrap"><select id="pRegion" class="grow"></select>' +
          '<button class="opt" data-pend="newcity">Создать город и добавить</button>' +
          '<button class="opt" data-pend="regiononly">Только в регион</button></div>';
        if (data.suggestions.length) {
          html += '<p class="muted">Возможно, вы имели в виду:</p><div class="row wrap">';
          data.suggestions.slice(0, 6).forEach(function (s, i) {
            html += '<button class="opt ghost" data-pend="sug" data-i="' + i + '">' + esc(s.label) + ' ' + catBadge(s.region, true) + '</button>';
          });
          html += '</div>';
        }
      }
      html += '<div class="row"><button class="ghost" data-pend="cancel">Отмена</button></div>';
      box.innerHTML = html;
      box.classList.remove('hidden');
      if ($('pRegion')) fillRegionSelect($('pRegion'), '');
    }

    $('qPending').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pend]');
      if (!b || !pendingState) return;
      var act = b.getAttribute('data-pend');
      var data = pendingState;
      var i = Number(b.getAttribute('data-i'));
      if (act === 'cancel') { hidePending(); return; }
      if (act === 'amb') {
        var o = data.options[i];
        if (addRecord(o.region, o.city, data.value)) afterQuick();
      } else if (act === 'sug') {
        var s = data.suggestions[i];
        if (s && addRecord(s.region, s.city || null, data.value)) afterQuick();
      } else if (act === 'regiononly') {
        var r1 = $('pRegion').value;
        if (addRecord(r1, null, data.value)) afterQuick();
      } else if (act === 'newcity') {
        var r2 = $('pRegion').value;
        var ok = attempt(function (s) {
          var city = addCustomCity(s, r2, data.name);
          change(s, r2, city, data.value);
        }, 'Создан город ' + data.name + ' (' + r2 + '), добавлено ' + sign(data.value));
        if (ok) afterQuick();
      }
    });

    $('qName').addEventListener('input', function () {
      hidePending();
      updatePreview();
    });
    $('qValue').addEventListener('input', function () { updatePreview(); });
    $('qName').addEventListener('keydown', function (e) {
      var visible = !$('suggest').classList.contains('hidden') && suggestItems.length;
      if (e.key === 'ArrowDown' && visible) {
        e.preventDefault();
        suggestIndex = (suggestIndex + 1) % suggestItems.length;
        renderSuggest();
      } else if (e.key === 'ArrowUp' && visible) {
        e.preventDefault();
        suggestIndex = suggestIndex <= 0 ? suggestItems.length - 1 : suggestIndex - 1;
        renderSuggest();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (visible && suggestIndex >= 0) { pickSuggestion(suggestIndex); return; }
        quickSubmit();
      } else if (e.key === 'Escape') {
        $('suggest').classList.add('hidden');
      }
    });
    $('suggest').addEventListener('mousedown', function (e) {
      var el = e.target.closest('.sg');
      if (el) { e.preventDefault(); pickSuggestion(Number(el.getAttribute('data-i'))); }
    });
    $('qName').addEventListener('blur', function () {
      setTimeout(function () {
        if (document.activeElement !== $('qName')) hideSuggest();
      }, 150);
    });
    $('qName').addEventListener('focus', function () { updatePreview(); });
    $('qAdd').addEventListener('click', quickSubmit);
    $('qUndo').addEventListener('click', undo);

    function undo() {
      if (!history.length) { toast('Нечего отменять'); return; }
      state = JSON.parse(history.pop());
      save();
      render();
      toast('Последнее действие отменено');
    }

    /* ---------- Добавление региона без привязки ---------- */

    $('roAdd').addEventListener('click', function () {
      var v = Number($('roValue').value);
      if (!Number.isInteger(v) || v === 0) { toast('Введите целое число, не равное 0'); return; }
      var r = $('roRegion').value;
      if (attempt(function (s) { change(s, r, null, v); }, 'Регион ' + r + ': ' + sign(v))) {
        $('roValue').value = 1;
      }
    });

    /* ---------- Справочник: новый город вручную ---------- */

    $('cAdd').addEventListener('click', function () {
      var name = $('cName').value;
      var r = $('cRegion').value;
      if (attempt(function (s) { addCustomCity(s, r, name); }, 'Город добавлен в справочник')) {
        $('cName').value = '';
      }
    });
    $('cName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('cAdd').click(); }
    });

    /* ---------- Статистика и список ---------- */

    $('fSearch').addEventListener('input', renderList);
    $('fSort').addEventListener('change', renderList);
    $('fZero').addEventListener('change', renderList);

    $('list').addEventListener('click', function (e) {
      // Раскрытие региона управляем сами: так поиск не «запоминает» раскрытие
      var sm = e.target.closest('summary');
      if (sm) {
        e.preventDefault();
        var det = sm.parentElement;
        det.open = !det.open;
        var rk = det.getAttribute('data-r');
        if (det.open) openRegions[rk] = true; else delete openRegions[rk];
        return;
      }
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act');
      var r = b.getAttribute('data-r');
      var c = b.getAttribute('data-c');
      if (act === 'c-inc' || act === 'c-dec') {
        attempt(function (s) { change(s, r, c, act === 'c-inc' ? 1 : -1); },
          (act === 'c-inc' ? '+1' : '-1') + ': ' + c);
      } else if (act === 'c-edit') {
        var cur = state.cities[cityKey(r, c)] ? state.cities[cityKey(r, c)].value : 0;
        var v = askInt('Новое значение для города «' + c + '»:', cur);
        if (v !== null) attempt(function (s) { setCityValue(s, r, c, v); }, 'Значение обновлено: ' + c);
      } else if (act === 'c-del') {
        if (confirm('Удалить данные по городу «' + c + '» (' + r + ')?')) {
          attempt(function (s) {
            var rec = s.cities[cityKey(r, c)];
            if (rec) change(s, r, c, -rec.value);
          }, 'Город удалён из статистики: ' + c);
        }
      } else if (act === 'r-edit') {
        var dv = directValue(state, r);
        var nv = askInt('Значение региона «' + r + '» без привязки к городу (сейчас ' + fmt(dv) + '):', dv);
        if (nv !== null) attempt(function (s) { setDirectValue(s, r, nv); }, 'Значение обновлено: ' + r);
      } else if (act === 'r-inc' || act === 'r-dec') {
        attempt(function (s) { change(s, r, null, act === 'r-inc' ? 1 : -1); },
          (act === 'r-inc' ? '+1' : '-1') + ': ' + r + ' (без города)');
      } else if (act === 'r-clear') {
        if (confirm('Обнулить все данные региона «' + r + '», включая города?')) {
          attempt(function (s) { clearRegion(s, r); }, 'Данные региона обнулены: ' + r);
        }
      }
    });

    function askInt(message, current) {
      var txt = window.prompt(message, String(current));
      if (txt === null) return null;
      var v = Number(String(txt).replace(/\s/g, ''));
      if (!Number.isInteger(v)) { toast('Нужно целое число'); return null; }
      return v;
    }

    function renderSummary() {
      var s = summary(state);
      $('sTotal').textContent = fmt(s.total);
      $('sRegions').textContent = fmt(s.regionsWithData);
      $('sCities').textContent = fmt(s.citiesWithData);
    }

    function renderList() {
      var q = normKey(stripPrefix($('fSearch').value));
      var sortBy = $('fSort').value;
      var showZero = $('fZero').checked;
      var fcat = $('fCat').value;
      renderCatTotals();
      var html = '';
      var shown = 0;
      var list = REGION_NAMES.slice();
      list.sort(function (a, b) {
        if (sortBy === 'name') return collator.compare(a, b);
        var d = (state.regions[b] || 0) - (state.regions[a] || 0);
        return d !== 0 ? d : collator.compare(a, b);
      });
      list.forEach(function (r) {
        var has = regionHasData(state, r);
        if (fcat) {
          var rc = categoryOf(cats, r);
          if ((rc ? rc.id : '-') !== fcat) return;
        }
        var cities = cityRecords(state, r);
        var regionMatch = !q || normKey(r).indexOf(q) >= 0;
        var visibleCities = cities;
        if (q && !regionMatch) {
          visibleCities = cities.filter(function (c) { return normKey(c.city).indexOf(q) >= 0; });
          if (!visibleCities.length) return;
        }
        // Без поиска показываем только регионы с данными (или все, если включено);
        // при поиске по названию региона — всегда
        if (!has && !showZero && !(q && regionMatch)) return;
        var total = state.regions[r] || 0;
        var direct = directValue(state, r);
        shown++;
        var isOpen = q || openRegions[r] ? ' open' : '';
        var rcat = categoryOf(cats, r);
        html += '<details class="reg' + (rcat ? (rcat.color ? ' catc' : ' catplain') : '') + '" data-r="' + esc(r) + '"' + isOpen + catStyle(rcat) + '>' +
          '<summary><span class="rname">' + esc(r) + '</span>' + catBadge(r, true) +
          '<span class="meta">' + (cities.length ? 'городов: ' + cities.length : 'без городов') + '</span>' +
          '<span class="val ' + cls(total) + '">' + sign(total) + '</span></summary>' +
          '<div class="body">' +
          '<div class="line direct"><span>Без привязки к городу</span><b class="' + cls(direct) + '">' + sign(direct) + '</b>' +
          '<span class="btns">' +
          '<button data-act="r-dec" data-r="' + esc(r) + '" title="Минус 1">−1</button>' +
          '<button data-act="r-inc" data-r="' + esc(r) + '" title="Плюс 1">+1</button>' +
          '<button data-act="r-edit" data-r="' + esc(r) + '">Изменить</button></span></div>';
        visibleCities.forEach(function (c) {
          html += '<div class="line"><span>' + esc(c.city) + '</span><b class="' + cls(c.value) + '">' + sign(c.value) + '</b>' +
            '<span class="btns">' +
            '<button data-act="c-dec" data-r="' + esc(r) + '" data-c="' + esc(c.city) + '" title="Минус 1">−1</button>' +
            '<button data-act="c-inc" data-r="' + esc(r) + '" data-c="' + esc(c.city) + '" title="Плюс 1">+1</button>' +
            '<button data-act="c-edit" data-r="' + esc(r) + '" data-c="' + esc(c.city) + '">Изменить</button>' +
            '<button class="danger-s" data-act="c-del" data-r="' + esc(r) + '" data-c="' + esc(c.city) + '">Удалить</button>' +
            '</span></div>';
        });
        if (has) {
          html += '<div class="line foot"><button class="danger-s" data-act="r-clear" data-r="' + esc(r) + '">Обнулить регион целиком</button></div>';
        }
        html += '</div></details>';
      });
      if (!shown) {
        html = '<p class="muted empty">' + (q ? 'Ничего не найдено.' : 'Пока нет данных. Добавьте первый город или регион в блоке «Быстрый ввод».') + '</p>';
      }
      $('list').innerHTML = html;
    }

    function renderCustom() {
      var c = state.custom || [];
      if (!c.length) { $('customList').innerHTML = '<p class="muted">Добавленных вручную городов пока нет.</p>'; return; }
      $('customList').innerHTML = '<ul class="custom">' + c.map(function (x) {
        return '<li><span>' + esc(x.city) + ' <small>(' + esc(x.region) + ')</small></span>' +
          '<button class="danger-s" data-cdel="1" data-r="' + esc(x.region) + '" data-c="' + esc(x.city) + '">Удалить</button></li>';
      }).join('') + '</ul>';
    }

    $('customList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cdel]');
      if (!b) return;
      var r = b.getAttribute('data-r');
      var c = b.getAttribute('data-c');
      if (!confirm('Удалить город «' + c + '» из справочника? Его данные тоже будут обнулены.')) return;
      attempt(function (s) { removeCustomCity(s, r, c); }, 'Город удалён из справочника');
    });

    function render() {
      renderSummary();
      renderList();
      renderCustom();
      updatePreview();
    }

    /* ---------- Экспорт / импорт ---------- */

    function download(name, text, type) {
      var blob = new Blob([text], { type: type });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 0);
    }
    function dateStamp() {
      var d = new Date();
      function p(n) { return String(n).padStart(2, '0'); }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }

    $('exJson').addEventListener('click', function () {
      download('regions-stats-' + dateStamp() + '.json', toJsonText(state, cats), 'application/json');
      toast('JSON сохранён: это полная резервная копия');
    });
    $('exCsv').addEventListener('click', function () {
      download('regions-stats-' + dateStamp() + '.csv', toCsvText(state), 'text/csv;charset=utf-8');
      toast('CSV сохранён');
    });

    $('imFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      var mode = document.querySelector('input[name="imMode"]:checked').value;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var text = String(reader.result);
          var isJson = /\.json$/i.test(f.name) || text.replace(/^\uFEFF/, '').trim().charAt(0) === '{';
          var parsed = isJson ? parseJsonText(text) : parseCsvText(text);
          var fileCats = null;
          if (isJson) {
            var rawObj = JSON.parse(text.replace(/^\uFEFF/, ''));
            if (rawObj && rawObj.categories) fileCats = validateCats(rawObj.categories);
          }
          if (mode === 'replace' && !confirm('Текущие данные будут полностью заменены данными из файла. Продолжить?')) return;
          var next = mode === 'replace' ? emptyState() : cloneState(state);
          applyEntries(next, parsed.entries, parsed.customs);
          var cnt = parsed.entries.length;
          commit(next, (mode === 'replace' ? 'Данные заменены' : 'Данные добавлены') + ' из файла (записей: ' + cnt + ')');
          if (fileCats && confirm('В файле есть категории регионов. Загрузить их тоже (текущие категории будут заменены)?')) {
            commitCats(fileCats, 'Статистика и категории загружены из файла');
          }
        } catch (err) {
          toast('Импорт не выполнен: ' + err.message);
        }
      };
      reader.readAsText(f, 'utf-8');
    });

    $('clearAll').addEventListener('click', function () {
      if (!confirm('Удалить ВСЕ данные в этом браузере? Сделайте экспорт, если не уверены.')) return;
      commit(emptyState(), 'Все данные очищены (отменить можно кнопкой «Отменить последнее»)');
    });

    /* ---------- Категории: общее ---------- */

    function catStyle(c) { return c && c.color ? ' style="--c:' + c.color + '"' : ''; }
    function catBadgeOf(c) {
      if (!c) return '<span class="cat nocat">без категории</span>';
      return '<span class="cat' + (c.color ? '' : ' plain') + '"' + catStyle(c) + '>' + esc(c.name) + '</span>';
    }
    function catBadge(region, hideNone) {
      var c = categoryOf(cats, region);
      if (!c && hideNone) return '';
      return catBadgeOf(c);
    }
    function catSuffix(region) {
      var c = categoryOf(cats, region);
      return c ? ' · ' + c.name : '';
    }
    // Подкрашивает блок под категорию региона
    function paintCat(el, region, base) {
      var c = region ? categoryOf(cats, region) : null;
      el.className = base + (region ? (c ? (c.color ? ' catc' : ' catplain') : ' catnone') : '');
      if (c && c.color) el.style.setProperty('--c', c.color); else el.style.removeProperty('--c');
    }

    function saveCats() {
      try { localStorage.setItem(CATS_KEY, JSON.stringify(cats)); }
      catch (e) { toast('Не удалось сохранить категории: ' + e.message); }
    }

    function commitCats(next, msg) {
      catHistory.push(JSON.stringify(cats));
      if (catHistory.length > MAX_HISTORY) catHistory.shift();
      cats = next;
      saveCats();
      renderAllCats();
      if (msg) toast(msg);
    }

    function cloneCats(c) { return JSON.parse(JSON.stringify(c)); }

    function assignCategory(region, id) {
      var prev = categoryOf(cats, region);
      var next = cloneCats(cats);
      setRegionCategory(next, region, id || null);
      var nc = getCategory(id);
      var msg;
      if (!nc) msg = region + ': убран из категории ' + (prev ? prev.name : '');
      else if (prev && prev.id !== nc.id) msg = region + ': ' + prev.name + ' → ' + nc.name;
      else if (prev) { toast(region + ' уже в категории ' + nc.name); return; }
      else msg = region + ' → ' + nc.name;
      commitCats(next, msg);
    }

    function renderAllCats() {
      renderCats();
      renderList();
      renderRoCat();
      updatePreview();
      renderCatFound();
    }

    function renderRoCat() { $('roCat').innerHTML = catBadge($('roRegion').value); }
    $('roRegion').addEventListener('change', renderRoCat);

    function fillCatFilter() {
      var sel = $('fCat');
      CATEGORIES.forEach(function (c) {
        var o = document.createElement('option');
        o.value = c.id; o.textContent = c.name;
        sel.appendChild(o);
      });
      var o2 = document.createElement('option');
      o2.value = '-'; o2.textContent = 'Без категории';
      sel.appendChild(o2);
    }
    $('fCat').addEventListener('change', renderList);

    function renderCatTotals() {
      var groups = CATEGORIES.map(function (c) { return { id: c.id, cat: c, sum: 0, n: 0 }; });
      groups.push({ id: '-', cat: null, sum: 0, n: 0 });
      var any = false;
      REGION_NAMES.forEach(function (r) {
        if (!regionHasData(state, r)) return;
        any = true;
        var c = categoryOf(cats, r);
        var g = groups.filter(function (x) { return x.id === (c ? c.id : '-'); })[0];
        g.sum += state.regions[r] || 0;
        g.n++;
      });
      if (!any) { $('catTotals').innerHTML = ''; return; }
      var cur = $('fCat').value;
      $('catTotals').innerHTML = groups.filter(function (g) { return g.n; }).map(function (g) {
        return '<button class="ctot' + (cur === g.id ? ' on' : '') + '" data-fcat="' + g.id + '">' +
          catBadgeOf(g.cat) + '<b class="' + cls(g.sum) + '">' + sign(g.sum) + '</b>' +
          '<small>' + g.n + ' рег.</small></button>';
      }).join('') + (cur ? '<button class="ghost" data-fcat="">× сбросить фильтр</button>' : '');
    }
    $('catTotals').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fcat]');
      if (!b) return;
      var v = b.getAttribute('data-fcat');
      $('fCat').value = $('fCat').value === v ? '' : v;
      renderList();
    });

    /* ---------- Вкладка «Категории» ---------- */

    function chipHtml(r, withDots) {
      var v = state.regions[r] || 0;
      var hl = isChipHit(r) ? ' hl' : '';
      var h = '<span class="chip' + hl + '" data-r="' + esc(r) + '"><span>' + esc(r) + '</span>' +
        (v ? '<b class="' + cls(v) + '">' + sign(v) + '</b>' : '');
      if (withDots) {
        h += '<span class="dots">' + CATEGORIES.map(function (c) {
          return '<button class="dot' + (c.color ? '' : ' plain') + '"' + catStyle(c) + ' data-catset="' + c.id +
            '" data-r="' + esc(r) + '" title="В категорию ' + esc(c.name) + '"></button>';
        }).join('') + '</span>';
      } else {
        h += '<button class="x" data-catset="" data-r="' + esc(r) + '" title="Убрать из категории">×</button>';
      }
      return h + '</span>';
    }

    function addSelectHtml(c) {
      var html = '<select data-catadd="' + c.id + '"><option value="">+ добавить регион…</option>';
      REGION_NAMES.slice().sort(collator.compare).forEach(function (r) {
        var cur = categoryOf(cats, r);
        if (cur && cur.id === c.id) return;
        html += '<option value="' + esc(r) + '">' + esc(r) + (cur ? '  (сейчас: ' + esc(cur.name) + ')' : '') + '</option>';
      });
      return html + '</select>';
    }

    function blockHtml(c) {
      var list = regionsInCategory(cats, c.id);
      var sum = list.reduce(function (a, r) { return a + (state.regions[r] || 0); }, 0);
      return '<section class="card catblock' + (c.color ? '' : ' plain') + '" data-cat="' + c.id + '"' + catStyle(c) + '>' +
        '<header><span class="cat' + (c.color ? '' : ' plain') + '"' + catStyle(c) + '>' + esc(c.name) + '</span>' +
        '<span class="muted">' + list.length + ' рег. · ' + esc(c.desc.toLowerCase()) + '</span>' +
        '<span class="csum ' + cls(sum) + '" title="Сумма статистики по категории">' + sign(sum) + '</span></header>' +
        '<div class="chips">' + (list.length ? list.map(function (r) { return chipHtml(r, false); }).join('')
          : '<span class="muted small">Пока пусто — добавьте регионы ниже.</span>') + '</div>' +
        addSelectHtml(c) + '</section>';
    }

    function renderCats() {
      $('catGrid').innerHTML = CATEGORIES.filter(function (c) { return c.color; }).map(blockHtml).join('');
      $('catUbirai').innerHTML = blockHtml(getCategory('ubirai'));
      var none = regionsInCategory(cats, null);
      $('catNone').innerHTML = '<section class="card catblock nonecat"><header><span class="cat nocat">БЕЗ КАТЕГОРИИ</span>' +
        '<span class="muted">' + none.length + ' рег. · цветная точка — отправить в категорию</span></header>' +
        '<div class="chips">' + (none.length ? none.map(function (r) { return chipHtml(r, true); }).join('')
          : '<span class="muted small">Все регионы распределены по категориям.</span>') + '</div></section>';
    }

    function renderCatFound() {
      var box = $('catFound');
      var txt = $('catSearch').value.trim();
      catQuery = txt ? normKey(stripPrefix(txt)) : '';
      catFoundRegion = null;
      box.className = 'preview';
      if (!txt) { box.innerHTML = ''; markChips(); return; }
      var res = resolveName(state, txt);
      var region = res.type === 'region' || res.type === 'city' ? res.region : null;
      if (!region) {
        var sg = suggest(state, catQuery, null).filter(function (x) { return x.kind === 'region'; });
        if (sg.length === 1) region = sg[0].region;
        else {
          box.innerHTML = sg.length
            ? 'Найдено: ' + sg.slice(0, 8).map(function (x) { return '<b>' + esc(x.region) + '</b> ' + catBadge(x.region); }).join(' · ')
            : '<span class="muted">Регион не найден</span>';
          markChips();
          return;
        }
      }
      catFoundRegion = region;
      paintCat(box, region, 'preview');
      box.innerHTML = (res.type === 'city' ? 'Город <b>' + esc(res.city) + '</b> → ' : '') +
        'Регион <b>' + esc(region) + '</b> ' + catBadge(region) +
        '<div class="row wrap setrow">Перенести в: ' + CATEGORIES.map(function (c) {
          return '<button class="setbtn' + (c.color ? '' : ' plain') + '"' + catStyle(c) + ' data-catset="' + c.id + '" data-r="' + esc(region) + '">' + esc(c.name) + '</button>';
        }).join('') + '<button class="ghost" data-catset="" data-r="' + esc(region) + '">убрать категорию</button></div>';
      markChips();
    }

    function isChipHit(r) {
      return !!catQuery && (r === catFoundRegion || normKey(r).indexOf(catQuery) >= 0);
    }
    function markChips() {
      document.querySelectorAll('#tab-cats .chip').forEach(function (el) {
        el.classList.toggle('hl', isChipHit(el.getAttribute('data-r')));
      });
    }

    $('catSearch').addEventListener('input', renderCatFound);

    $('tab-cats').addEventListener('click', function (e) {
      var b = e.target.closest('[data-catset]');
      if (!b) return;
      assignCategory(b.getAttribute('data-r'), b.getAttribute('data-catset'));
    });
    $('tab-cats').addEventListener('change', function (e) {
      var sel = e.target.closest('select[data-catadd]');
      if (!sel || !sel.value) return;
      assignCategory(sel.value, sel.getAttribute('data-catadd'));
    });

    $('catUndo').addEventListener('click', function () {
      if (!catHistory.length) { toast('Нечего отменять'); return; }
      cats = JSON.parse(catHistory.pop());
      saveCats();
      renderAllCats();
      toast('Последнее изменение категорий отменено');
    });
    $('catReset').addEventListener('click', function () {
      if (!confirm('Вернуть исходные списки категорий? Ваши изменения в категориях будут заменены.')) return;
      commitCats(defaultCats(), 'Исходные списки восстановлены');
    });
    $('catClear').addEventListener('click', function () {
      if (!confirm('Убрать все регионы из всех категорий?')) return;
      commitCats(emptyCats(), 'Все категории очищены (можно отменить)');
    });
    $('catExport').addEventListener('click', function () {
      download('regions-categories-' + dateStamp() + '.json', catsToJsonText(cats), 'application/json');
      toast('Категории сохранены в файл');
    });
    $('catImport').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(String(reader.result).replace(/^\uFEFF/, ''));
          if (!obj || !obj.categories) throw new Error('в файле нет категорий');
          var next = validateCats(obj.categories);
          commitCats(next, 'Категории загружены из файла (регионов: ' + Object.keys(next.map).length + ')');
        } catch (err) {
          toast('Импорт категорий не выполнен: ' + err.message);
        }
      };
      reader.readAsText(f, 'utf-8');
    });

    /* ---------- Вкладки ---------- */
    function showTab(name) {
      if (name !== 'cats') name = 'stats';
      document.querySelectorAll('.tab').forEach(function (t) {
        t.classList.toggle('active', t.getAttribute('data-tab') === name);
      });
      $('tab-stats').classList.toggle('hidden', name !== 'stats');
      $('tab-cats').classList.toggle('hidden', name !== 'cats');
      try { window.history.replaceState(null, '', name === 'cats' ? '#cats' : location.pathname + location.search); } catch (e) { /* file:// и т. п. */ }
    }
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showTab(t.getAttribute('data-tab')); });
    });

    /* ---------- Старт ---------- */
    fillRegionSelect($('roRegion'), '');
    fillRegionSelect($('cRegion'), '');
    fillCatFilter();
    render();
    renderCats();
    renderRoCat();
    showTab(location.hash === '#cats' ? 'cats' : 'stats');
  })();
}
