'use strict';
/* open-holidays-calendar explorer: self-contained deterministic engine, no network, no deps */
const $ = (s, r = document) => r.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const U = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const ds = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const addD = (d, n) => new Date(d.getTime() + n * 864e5);
const pd = s => { const [y, m, d] = s.split('-').map(Number); return U(y, m, d); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* ---- Easter (Meeus/Jones/Butcher Gregorian; Julian/Orthodox converted +13d for 1900-2099) ---- */
function easterWestern(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31), dy = (h + l - 7 * m + 114) % 31 + 1;
  return U(y, mo, dy);
}
function easterOrthodox(y) {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7,
    mo = Math.floor((d + e + 114) / 31), dy = (d + e + 114) % 31 + 1;
  return addD(U(y, mo, dy), 13);
}

/* ---- Rule evaluation ---- */
function nth(y, m, dow, n) {
  if (n > 0) { const f = U(y, m, 1).getUTCDay(); return U(y, m, 1 + (dow - f + 7) % 7 + (n - 1) * 7); }
  const last = U(y, m + 1, 0); return addD(last, -((last.getUTCDay() - dow + 7) % 7));
}
function compute(rule, y) {
  let m;
  if ((m = /^fixed:(\d\d)-(\d\d)$/.exec(rule))) return U(y, +m[1], +m[2]);
  if ((m = /^easter([+-]\d+)$/.exec(rule))) return addD(easterWestern(y), +m[1]);
  if ((m = /^orth([+-]\d+)$/.exec(rule))) return addD(easterOrthodox(y), +m[1]);
  if ((m = /^nth:(-?\d):(\d):(\d+)$/.exec(rule))) return nth(y, +m[3], +m[2], +m[1]);
  if ((m = /^before:(\d):(\d\d)-(\d\d)$/.exec(rule))) { // last weekday strictly before date
    const b = U(y, +m[2], +m[3]); return addD(b, -(((b.getUTCDay() - +m[1] + 7) % 7) || 7));
  }
  if ((m = /^after:(\d):(\d\d)-(\d\d)$/.exec(rule))) { // first weekday on/after date
    const b = U(y, +m[2], +m[3]); return addD(b, (+m[1] - b.getUTCDay() + 7) % 7);
  }
  throw new Error('bad rule ' + rule);
}
function describe(rule) {
  let m;
  if ((m = /^fixed:(\d\d)-(\d\d)$/.exec(rule))) return 'fixed ' + m[1] + '-' + m[2] + ' (' + MON[+m[1] - 1].slice(0, 3) + ' ' + +m[2] + ')';
  if ((m = /^nth:(-?\d):(\d):(\d+)$/.exec(rule))) return (m[1] === '-1' ? 'last' : ['', '1st', '2nd', '3rd', '4th', '5th'][+m[1]]) + ' ' + DOW[+m[2]] + ' ' + MON[+m[3] - 1].slice(0, 3);
  if ((m = /^before:(\d):(\d\d)-(\d\d)$/.exec(rule))) return DOW[+m[1]] + ' before ' + m[2] + '-' + m[3];
  if ((m = /^after:(\d):(\d\d)-(\d\d)$/.exec(rule))) return DOW[+m[1]] + ' on/after ' + m[2] + '-' + m[3];
  return rule;
}

/* ---- Rule data. "key=Local" references H, "Name|Local|rule" is inline ---- */
const H = {
  ny: 'New Year\'s Day|Neujahr|fixed:01-01', epi: 'Epiphany|Heilige Drei Könige|fixed:01-06', wd: 'International Women\'s Day|Frauentag|fixed:03-08',
  gf: 'Good Friday|Karfreitag|easter-2', es: 'Easter Sunday|Ostersonntag|easter+0', em: 'Easter Monday|Ostermontag|easter+1',
  lab: 'Labour Day|Tag der Arbeit|fixed:05-01', asc: 'Ascension Day|Christi Himmelfahrt|easter+39', ps: 'Pentecost Sunday|Pfingstsonntag|easter+49',
  pm: 'Whit Monday|Pfingstmontag|easter+50', cc: 'Corpus Christi|Fronleichnam|easter+60', ass: 'Assumption Day|Mariä Himmelfahrt|fixed:08-15',
  wk: 'World Children\'s Day|Weltkindertag|fixed:09-20', gu: 'German Unity Day|Tag der Deutschen Einheit|fixed:10-03',
  ref: 'Reformation Day|Reformationstag|fixed:10-31', as: 'All Saints\' Day|Allerheiligen|fixed:11-01', bb: 'Repentance and Prayer Day|Buß- und Bettag|before:3:11-23',
  x1: 'Christmas Day|1. Weihnachtstag|fixed:12-25', x2: 'St. Stephen\'s Day|2. Weihnachtstag|fixed:12-26', im: 'Immaculate Conception|Mariä Empfängnis|fixed:12-08',
  nat: 'Austrian National Day|Nationalfeiertag|fixed:10-26', aug1: 'Swiss National Day|Bundesfeier|fixed:08-01', ber: 'Berchtold\'s Day|Berchtoldstag|fixed:01-02',
  jos: 'St. Joseph\'s Day|Josefstag|fixed:03-19', flo: 'St. Florian\'s Day|Floriani|fixed:05-04', mar: 'St. Martin\'s Day|Martinstag|fixed:11-11',
  leo: 'St. Leopold\'s Day|Leopoldi|fixed:11-15', rup: 'St. Rupert\'s Day|Rupertitag|fixed:09-24', plb: 'Carinthian Plebiscite Day|10. Oktober|fixed:10-10',
  gb: 'Boxing Day|Boxing Day|fixed:12-26', mt: 'Maundy Thursday|Gründonnerstag|easter-3', ca: 'Armistice Day|Armistice|fixed:11-11',
  mon5: 'Early May Bank Holiday|Early May Bank Holiday|nth:1:1:5', mon5l: 'Spring Bank Holiday|Spring Bank Holiday|nth:-1:1:5',
  jeu: 'Jeûne genevois|Jeûne genevois|after:4:09-05', jf: 'Federal Fast Monday|Lundi du Jeûne|after:1:09-16', pp: 'Sts. Peter and Paul|Santi Pietro e Paolo|fixed:06-29',
  rep: 'Restoration of the Republic|Restauration de la République|fixed:12-31'
};
const DEB = ['ny', 'gf', 'em', 'lab', 'asc', 'pm', 'gu', 'x1', 'x2'];
const DEN = { BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen' };
const DEA = { BW: 'epi cc as', BY: 'epi cc ass as', BE: 'wd', BB: 'es ps ref', HB: 'ref', HH: 'ref', HE: 'cc', MV: 'wd ref', NI: 'ref', NW: 'cc as', RP: 'cc as', SL: 'cc ass as', SN: 'ref bb', ST: 'epi ref', SH: 'ref', TH: 'wk ref' };
const ATN = ['Burgenland', 'Kärnten', 'Niederösterreich', 'Oberösterreich', 'Salzburg', 'Steiermark', 'Tirol', 'Vorarlberg', 'Wien'];
const ATA = ['mar', 'jos plb', 'leo jos', 'flo', 'rup', 'jos', 'jos', 'jos', 'leo'];
const CHN = { ZH: 'Zürich', BE: 'Bern', GE: 'Genève', TI: 'Ticino', VD: 'Vaud', BS: 'Basel-Stadt', LU: 'Luzern', SG: 'St. Gallen' };
const CHA = { ZH: 'ber gf em lab pm x2', BE: 'ber gf em pm x2', GE: 'gf em pm jeu rep x2', TI: 'epi jos em lab pp cc ass as im x2', VD: 'ber gf em pm jf x2', BS: 'lab gf em pm x2', LU: 'ber gf em cc ass as im x2', SG: 'ber gf em pm as x2' };
const sp = s => s.split(' ');
const subsOf = (names, adds) => Object.fromEntries(Object.keys(names).map(k => ['DE-' + k, { n: names[k], a: sp(adds[k]) }]));
const C = {
  DE: { n: 'Germany', h: DEB, s: subsOf(DEN, DEA) },
  AT: { n: 'Austria', h: sp('ny epi em lab asc pm cc ass nat as im x1 x2'), s: Object.fromEntries(ATN.map((n, i) => ['AT-' + (i + 1), { n, a: sp(ATA[i]) }])) },
  CH: { n: 'Switzerland', h: sp('ny asc aug1 x1'), s: Object.fromEntries(Object.keys(CHN).map(k => ['CH-' + k, { n: CHN[k], a: sp(CHA[k]) }])) },
  US: { n: 'United States', h: ['ny=New Year\'s Day', 'Martin Luther King Jr. Day|MLK Day|nth:3:1:1', 'Washington\'s Birthday|Presidents\' Day|nth:3:1:2', 'Memorial Day|Memorial Day|nth:-1:1:5', 'Juneteenth|Juneteenth|fixed:06-19', 'Independence Day|Independence Day|fixed:07-04', 'Labor Day|Labor Day|nth:1:1:9', 'Columbus Day|Columbus Day|nth:2:1:10', 'Veterans Day|Veterans Day|fixed:11-11', 'Thanksgiving|Thanksgiving|nth:4:4:11', 'x1=Christmas Day'] },
  GB: { n: 'United Kingdom', h: ['ny=New Year\'s Day', 'gf=Good Friday', 'mon5', 'mon5l', 'x1=Christmas Day', 'gb'], s: {
    'GB-ENG': { n: 'England', a: ['em=Easter Monday', 'Summer Bank Holiday|Summer Bank Holiday|nth:-1:1:8'] },
    'GB-SCT': { n: 'Scotland', a: ['2nd January|2nd January|fixed:01-02', 'Summer Bank Holiday|Summer Bank Holiday|nth:1:1:8', 'St Andrew\'s Day|St Andrew\'s Day|fixed:11-30'] },
    'GB-NIR': { n: 'Northern Ireland', a: ['em=Easter Monday', 'St Patrick\'s Day|St Patrick\'s Day|fixed:03-17', 'Battle of the Boyne|Orangemen\'s Day|fixed:07-12', 'Summer Bank Holiday|Summer Bank Holiday|nth:-1:1:8'] } } },
  FR: { n: 'France', h: ['ny=Jour de l\'an', 'em=Lundi de Pâques', 'lab=Fête du Travail', 'Victory in Europe Day|Victoire 1945|fixed:05-08', 'asc=Ascension', 'pm=Lundi de Pentecôte', 'Bastille Day|Fête nationale|fixed:07-14', 'ass=Assomption', 'as=Toussaint', 'ca=Armistice 1918', 'x1=Noël'] },
  IT: { n: 'Italy', h: ['ny=Capodanno', 'epi=Epifania', 'em=Lunedì dell\'Angelo', 'Liberation Day|Festa della Liberazione|fixed:04-25', 'lab=Festa dei lavoratori', 'Republic Day|Festa della Repubblica|fixed:06-02', 'ass=Ferragosto', 'as=Ognissanti', 'im=Immacolata Concezione', 'x1=Natale', 'x2=Santo Stefano'] },
  ES: { n: 'Spain', h: ['ny=Año Nuevo', 'epi=Epifanía del Señor', 'gf=Viernes Santo', 'lab=Fiesta del Trabajo', 'ass=Asunción', 'National Day|Fiesta Nacional de España|fixed:10-12', 'as=Todos los Santos', 'Constitution Day|Día de la Constitución|fixed:12-06', 'im=Inmaculada Concepción', 'x1=Navidad'] },
  NL: { n: 'Netherlands', h: ['ny=Nieuwjaarsdag', 'gf=Goede Vrijdag', 'es=Eerste Paasdag', 'em=Tweede Paasdag', 'King\'s Day|Koningsdag|fixed:04-27', 'Liberation Day|Bevrijdingsdag|fixed:05-05', 'asc=Hemelvaartsdag', 'ps=Eerste Pinksterdag', 'pm=Tweede Pinksterdag', 'x1=Eerste Kerstdag', 'x2=Tweede Kerstdag'] },
  BE: { n: 'Belgium', h: ['ny=Nieuwjaar', 'em=Paasmaandag', 'lab=Dag van de Arbeid', 'asc=O.L.H. Hemelvaart', 'pm=Pinkstermaandag', 'Belgian National Day|Nationale feestdag|fixed:07-21', 'ass=O.L.V. Hemelvaart', 'as=Allerheiligen', 'ca=Wapenstilstand', 'x1=Kerstmis'] },
  PL: { n: 'Poland', h: ['ny=Nowy Rok', 'epi=Trzech Króli', 'es=Wielkanoc', 'em=Poniedziałek Wielkanocny', 'Constitution Day|Święto Konstytucji 3 Maja|fixed:05-03', 'lab=Święto Pracy', 'ps=Zielone Świątki', 'cc=Boże Ciało', 'ass=Wniebowzięcie NMP', 'as=Wszystkich Świętych', 'Independence Day|Narodowe Święto Niepodległości|fixed:11-11', 'x1=Boże Narodzenie', 'x2=Drugi dzień Świąt'] },
  SE: { n: 'Sweden', h: ['ny=Nyårsdagen', 'epi=Trettondedag jul', 'gf=Långfredagen', 'es=Påskdagen', 'em=Annandag påsk', 'lab=Första maj', 'asc=Kristi himmelsfärdsdag', 'National Day|Nationaldagen|fixed:06-06', 'Midsummer Eve|Midsommarafton|after:5:06-19', 'All Saints\' Day|Alla helgons dag|after:6:10-31', 'Christmas Eve|Julafton|fixed:12-24', 'x1=Juldagen', 'x2=Annandag jul'] },
  NO: { n: 'Norway', h: ['ny=Første nyttårsdag', 'mt=Skjærtorsdag', 'gf=Langfredag', 'es=Første påskedag', 'em=Andre påskedag', 'lab=Arbeidernes dag', 'Constitution Day|Grunnlovsdagen|fixed:05-17', 'asc=Kristi himmelfartsdag', 'ps=Første pinsedag', 'pm=Andre pinsedag', 'x1=Første juledag', 'x2=Andre juledag'] },
  FI: { n: 'Finland', h: ['ny=Uudenvuodenpäivä', 'epi=Loppiainen', 'gf=Pitkäperjantai', 'es=Pääsiäispäivä', 'em=2. pääsiäispäivä', 'lab=Vappu', 'asc=Helatorstai', 'Midsummer Eve|Juhannusaatto|after:5:06-19', 'Independence Day|Itsenäisyyspäivä|fixed:12-06', 'Christmas Eve|Jouluaatto|fixed:12-24', 'x1=Joulupäivä', 'x2=Tapaninpäivä'] },
  DK: { n: 'Denmark', h: ['ny=Nytårsdag', 'mt=Skærtorsdag', 'gf=Langfredag', 'es=Påskedag', 'em=2. påskedag', 'asc=Kristi himmelfartsdag', 'ps=Pinsedag', 'pm=2. pinsedag', 'x1=Juledag', 'x2=2. juledag'] },
  IE: { n: 'Ireland', h: ['ny=New Year\'s Day', 'St Patrick\'s Day|St Patrick\'s Day|fixed:03-17', 'em=Easter Monday', 'May Bank Holiday|May Bank Holiday|nth:1:1:5', 'June Bank Holiday|June Bank Holiday|nth:1:1:6', 'August Bank Holiday|August Bank Holiday|nth:1:1:8', 'October Bank Holiday|October Bank Holiday|nth:-1:1:10', 'x1=Christmas Day', 'x2=St Stephen\'s Day'] },
  CA: { n: 'Canada (federal)', h: ['ny=New Year\'s Day', 'gf=Good Friday', 'Victoria Day|Victoria Day|before:1:05-25', 'Canada Day|Canada Day|fixed:07-01', 'Labour Day|Labour Day|nth:1:1:9', 'Truth and Reconciliation Day|Truth and Reconciliation Day|fixed:09-30', 'Thanksgiving|Thanksgiving|nth:2:1:10', 'Remembrance Day|Remembrance Day|fixed:11-11', 'x1=Christmas Day', 'gb'] },
  AU: { n: 'Australia (national)', h: ['ny=New Year\'s Day', 'Australia Day|Australia Day|fixed:01-26', 'gf=Good Friday', 'Easter Saturday|Easter Saturday|easter-1', 'em=Easter Monday', 'ANZAC Day|ANZAC Day|fixed:04-25', 'x1=Christmas Day', 'gb'] },
  NZ: { n: 'New Zealand', h: ['ny=New Year\'s Day', 'Day after New Year\'s Day|Day after New Year\'s Day|fixed:01-02', 'Waitangi Day|Waitangi Day|fixed:02-06', 'gf=Good Friday', 'em=Easter Monday', 'ANZAC Day|ANZAC Day|fixed:04-25', 'King\'s Birthday|King\'s Birthday|nth:1:1:6', 'Labour Day|Labour Day|nth:4:1:10', 'x1=Christmas Day', 'gb'] },
  JP: { n: 'Japan', h: ['ny=元日', 'Coming of Age Day|成人の日|nth:2:1:1', 'National Foundation Day|建国記念の日|fixed:02-11', 'Emperor\'s Birthday|天皇誕生日|fixed:02-23', 'Showa Day|昭和の日|fixed:04-29', 'Constitution Day|憲法記念日|fixed:05-03', 'Greenery Day|みどりの日|fixed:05-04', 'Children\'s Day|こどもの日|fixed:05-05', 'Marine Day|海の日|nth:3:1:7', 'Mountain Day|山の日|fixed:08-11', 'Respect for the Aged Day|敬老の日|nth:3:1:9', 'Sports Day|スポーツの日|nth:2:1:10', 'Culture Day|文化の日|fixed:11-03', 'Labour Thanksgiving Day|勤労感謝の日|fixed:11-23'] },
  BR: { n: 'Brazil', h: ['ny=Confraternização Universal', 'Carnival Tuesday|Terça-feira de Carnaval|easter-47', 'gf=Sexta-feira Santa', 'Tiradentes Day|Tiradentes|fixed:04-21', 'lab=Dia do Trabalho', 'cc=Corpus Christi', 'Independence Day|Independência do Brasil|fixed:09-07', 'Our Lady of Aparecida|Nossa Senhora Aparecida|fixed:10-12', 'All Souls\' Day|Finados|fixed:11-02', 'Republic Day|Proclamação da República|fixed:11-15', 'x1=Natal'] },
  MX: { n: 'Mexico', h: ['ny=Año Nuevo', 'Constitution Day|Día de la Constitución|nth:1:1:2', 'Benito Juárez\'s Birthday|Natalicio de Benito Juárez|nth:3:1:3', 'lab=Día del Trabajo', 'Independence Day|Día de la Independencia|fixed:09-16', 'Revolution Day|Día de la Revolución|nth:3:1:11', 'x1=Navidad'] },
  ZA: { n: 'South Africa', h: ['ny=New Year\'s Day', 'Human Rights Day|Human Rights Day|fixed:03-21', 'gf=Good Friday', 'Family Day|Family Day|easter+1', 'Freedom Day|Freedom Day|fixed:04-27', 'Workers\' Day|Workers\' Day|fixed:05-01', 'Youth Day|Youth Day|fixed:06-16', 'National Women\'s Day|National Women\'s Day|fixed:08-09', 'Heritage Day|Heritage Day|fixed:09-24', 'Day of Reconciliation|Day of Reconciliation|fixed:12-16', 'x1=Christmas Day', 'Day of Goodwill|Day of Goodwill|fixed:12-26'] },
  PT: { n: 'Portugal', h: ['ny=Ano Novo', 'gf=Sexta-feira Santa', 'es=Domingo de Páscoa', 'Freedom Day|Dia da Liberdade|fixed:04-25', 'lab=Dia do Trabalhador', 'cc=Corpo de Deus', 'Portugal Day|Dia de Portugal|fixed:06-10', 'ass=Assunção de Nossa Senhora', 'Republic Day|Implantação da República|fixed:10-05', 'as=Todos os Santos', 'Restoration of Independence|Restauração da Independência|fixed:12-01', 'im=Imaculada Conceição', 'x1=Natal'] },
  CZ: { n: 'Czechia', h: ['ny=Nový rok', 'gf=Velký pátek', 'em=Velikonoční pondělí', 'lab=Svátek práce', 'Victory Day|Den vítězství|fixed:05-08', 'Cyril and Methodius Day|Cyril a Metoděj|fixed:07-05', 'Jan Hus Day|Upálení mistra Jana Husa|fixed:07-06', 'Statehood Day|Den české státnosti|fixed:09-28', 'Independence Day|Den vzniku Československa|fixed:10-28', 'Struggle for Freedom Day|Den boje za svobodu|fixed:11-17', 'Christmas Eve|Štědrý den|fixed:12-24', 'x1=1. svátek vánoční', 'x2=2. svátek vánoční'] },
  GR: { n: 'Greece (Orthodox)', h: ['ny=Πρωτοχρονιά', 'epi=Θεοφάνεια', 'Clean Monday|Καθαρά Δευτέρα|orth-48', 'Independence Day|25η Μαρτίου|fixed:03-25', 'Orthodox Good Friday|Μεγάλη Παρασκευή|orth-2', 'Orthodox Easter Sunday|Κυριακή του Πάσχα|orth+0', 'Orthodox Easter Monday|Δευτέρα του Πάσχα|orth+1', 'lab=Εργατική Πρωτομαγιά', 'Orthodox Whit Monday|Αγίου Πνεύματος|orth+50', 'ass=Κοίμηση της Θεοτόκου', 'Ochi Day|Ημέρα του ΟΧΙ|fixed:10-28', 'x1=Χριστούγεννα', 'Synaxis of the Mother of God|Σύναξη της Θεοτόκου|fixed:12-26'] },
  HU: { n: 'Hungary', h: ['ny=Újév', 'National Day|Nemzeti ünnep|fixed:03-15', 'gf=Nagypéntek', 'em=Húsvéthétfő', 'lab=A munka ünnepe', 'pm=Pünkösdhétfő', 'St Stephen\'s Day|Államalapítás ünnepe|fixed:08-20', '1956 Revolution|Nemzeti ünnep|fixed:10-23', 'as=Mindenszentek', 'x1=Karácsony', 'x2=Karácsony másnapja'] },
  LU: { n: 'Luxembourg', h: ['ny=Neijoerschdag', 'em=Ouschterméindeg', 'lab=Dag vun der Aarbecht', 'Europe Day|Europadag|fixed:05-09', 'asc=Christi Himmelfaart', 'pm=Péngschtméindeg', 'National Day|Nationalfeierdag|fixed:06-23', 'ass=Léiffrawëschdag', 'as=Allerhellgen', 'x1=Chrëschtdag', 'x2=Stiefesdag'] },
  SK: { n: 'Slovakia', h: ['ny=Deň vzniku SR', 'epi=Zjavenie Pána', 'gf=Veľký piatok', 'em=Veľkonočný pondelok', 'lab=Sviatok práce', 'Victory Day|Deň víťazstva nad fašizmom|fixed:05-08', 'Cyril and Methodius Day|Sviatok sv. Cyrila a Metoda|fixed:07-05', 'SNP Anniversary|Výročie SNP|fixed:08-29', 'Constitution Day|Deň Ústavy SR|fixed:09-01', 'Our Lady of Sorrows|Sedembolestná Panna Mária|fixed:09-15', 'as=Sviatok všetkých svätých', 'Struggle for Freedom Day|Deň boja za slobodu|fixed:11-17', 'Christmas Eve|Štedrý deň|fixed:12-24', 'x1=Prvý sviatok vianočný', 'x2=Druhý sviatok vianočný'] },
  RO: { n: 'Romania (Orthodox)', h: ['ny=Anul Nou', 'Unification Day|Ziua Unirii|fixed:01-24', 'Orthodox Good Friday|Vinerea Mare|orth-2', 'Orthodox Easter Sunday|Paștele ortodox|orth+0', 'Orthodox Easter Monday|A doua zi de Paște|orth+1', 'lab=Ziua Muncii', 'Children\'s Day|Ziua Copilului|fixed:06-01', 'Orthodox Pentecost|Rusaliile|orth+49', 'Orthodox Whit Monday|A doua zi de Rusalii|orth+50', 'ass=Adormirea Maicii Domnului', 'St Andrew\'s Day|Sfântul Andrei|fixed:11-30', 'National Day|Ziua Națională|fixed:12-01', 'x1=Crăciun', 'x2=A doua zi de Crăciun'] }
};
/* School breaks: sample windows (illustrative; verify with KMK/state ministries) */
const SUMMER26 = { BW: '07-30 09-12', BY: '08-03 09-14', BE: '07-09 08-22', BB: '07-09 08-22', HB: '07-02 08-12', HH: '07-09 08-19', HE: '06-29 08-07', MV: '07-13 08-22', NI: '07-02 08-12', NW: '07-20 09-01', RP: '06-29 08-07', SL: '06-29 08-07', SN: '07-04 08-14', ST: '07-04 08-14', SH: '07-04 08-15', TH: '07-04 08-14' };
function schoolBreaks(cc, sub, y) {
  if (cc !== 'DE' || !sub) return [];
  const o = [{ n: 'Weihnachtsferien (sample)', a: y + '-12-23', b: y + '-12-31' }, { n: 'Weihnachtsferien (sample)', a: y + '-01-01', b: y + '-01-05' }];
  if (y === 2026 && SUMMER26[sub.slice(3)]) { const [a, b] = SUMMER26[sub.slice(3)].split(' '); o.push({ n: 'Sommerferien 2026 (sample)', a: y + '-' + a, b: y + '-' + b }); }
  return o;
}

/* ---- Resolve + cache ---- */
function res(x, cc) {
  let r;
  if (x.includes('|')) { const p = x.split('|'); return { id: x, name: p[0], local: p[1] || p[0], rule: p[2] }; }
  const i = x.indexOf('='), k = i < 0 ? x : x.slice(0, i), p = H[k].split('|');
  return { id: k, name: p[0], local: i >= 0 ? x.slice(i + 1) : (['DE', 'AT', 'CH'].includes(cc) ? p[1] : p[0]), rule: p[2] };
}
const cache = {};
function holidays(cc, sub, y) { // -> Map ISO date -> [{id,name,local,rule,scope}]
  const key = cc + '|' + sub + '|' + y; if (cache[key]) return cache[key];
  const m = new Map(), add = (x, scope) => { const h = res(x, cc); h.scope = scope; const d = ds(compute(h.rule, y)); (m.get(d) || m.set(d, []).get(d)).push(h); };
  C[cc].h.forEach(x => add(x, 'nationwide'));
  if (sub && C[cc].s && C[cc].s[sub]) C[cc].s[sub].a.forEach(x => add(x, 'regional (' + C[cc].s[sub].n + ')'));
  return cache[key] = m;
}
const isWE = d => d.getUTCDay() === 0 || d.getUTCDay() === 6;
function holOn(cc, sub, d) { return holidays(cc, sub, d.getUTCFullYear()).get(ds(d)) || []; }

/* ---- UI state ---- */
const st = { cc: 'DE', sub: 'DE-BY', y: new Date().getFullYear() };
if (st.y < 2000 || st.y > 2050) st.y = 2026;
const opt = (v, t, sel) => '<option value="' + v + '"' + (sel ? ' selected' : '') + '>' + t + '</option>';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function fillSel() {
  $('#cc').innerHTML = Object.keys(C).map(k => opt(k, k + ' · ' + C[k].n, k === st.cc)).join('');
  const subs = C[st.cc].s ? Object.keys(C[st.cc].s) : [];
  if (!subs.includes(st.sub)) st.sub = subs[0] || '';
  $('#sub').innerHTML = subs.length ? subs.map(k => opt(k, k + ' · ' + C[st.cc].s[k].n, k === st.sub)).join('') : opt('', '— nationwide only —');
  $('#sub').disabled = !subs.length;
  let ys = ''; for (let y = 2000; y <= 2050; y++) ys += opt(y, y, y === st.y); $('#yr').innerHTML = ys;
}

function renderHeat() {
  const y = st.y, hm = holidays(st.cc, st.sub, y), br = schoolBreaks(st.cc, st.sub, y);
  const inBreak = d => br.find(b => d >= b.a && d <= b.b);
  let h = '', nHol = 0, nBiz = 0, nSch = 0;
  for (let m = 1; m <= 12; m++) {
    const first = U(y, m, 1), dim = U(y, m + 1, 0).getUTCDate(), off = (first.getUTCDay() + 6) % 7;
    h += '<div class="month"><h3>' + MON[m - 1] + '</h3><div class="grid">' + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => '<i class="dh">' + x + '</i>').join('') + '<i></i>'.repeat(off);
    for (let d = 1; d <= dim; d++) {
      const dt = U(y, m, d), s = ds(dt), hs = hm.get(s), we = isWE(dt), sb = inBreak(s);
      let c = 'biz';
      if (hs) c = hs.some(x => x.scope === 'nationwide') ? 'ph' : 'sh'; else if (we) c = 'we'; else if (sb) c = 'sb';
      if (hs && !we) nHol++; if (!hs && !we) nBiz++; if (sb) nSch++;
      h += '<button class="c ' + c + (sb && hs ? ' sbo' : '') + '" data-d="' + s + '">' + d + '</button>';
    }
    h += '</div></div>';
  }
  $('#heat').innerHTML = h;
  $('#stats').innerHTML = '<b>' + st.cc + (st.sub ? '/' + st.sub : '') + ' ' + y + '</b>: ' + hm.size + ' holiday dates (' + nHol + ' on weekdays) · ' + nBiz + ' business days · ' + nSch + ' school-break days · Easter ' + ds(easterWestern(y)) + ' · Orthodox ' + ds(easterOrthodox(y));
  inspect(ds(U(y, 1, 1)));
}
function inspect(s) {
  const d = pd(s), hs = holOn(st.cc, st.sub, d), sb = schoolBreaks(st.cc, st.sub, d.getUTCFullYear()).filter(b => s >= b.a && s <= b.b);
  let h = '<h4>' + DOW[d.getUTCDay()] + ' ' + s + '</h4>';
  if (!hs.length) h += '<p>' + (isWE(d) ? '<span class="tg we">Weekend</span>' : '<span class="tg biz">Business day</span>') + '</p>';
  hs.forEach(x => h += '<p><span class="tg ' + (x.scope === 'nationwide' ? 'ph' : 'sh') + '">' + (x.scope === 'nationwide' ? 'Public holiday' : 'Subdivision holiday') + '</span><br><b>' + esc(x.name) + '</b><br>Local: ' + esc(x.local) + '<br>Rule: <code>' + esc(x.rule) + '</code> · ' + esc(describe(x.rule)) + '<br>Scope: ' + esc(x.scope) + '</p>');
  if (hs.length && isWE(d)) h += '<p class="dim">Falls on a weekend.</p>';
  sb.forEach(b => h += '<p><span class="tg sb">School break</span> ' + esc(b.n) + ' ' + b.a + ' → ' + b.b + '</p>');
  $('#insp').innerHTML = h;
}

function renderMatrix() {
  const cc = $('#mcc').value, y = st.y, c = C[cc], subs = Object.keys(c.s);
  const rows = new Map(), put = (x, k) => { const h = res(x, cc); if (!rows.has(h.id)) rows.set(h.id, { h, set: new Set() }); if (k) rows.get(h.id).set.add(k); return h.id; };
  c.h.forEach(x => { const id = put(x); subs.forEach(k => rows.get(id).set.add(k)); });
  subs.forEach(k => c.s[k].a.forEach(x => put(x, k)));
  let t = '<table><thead><tr><th>Holiday</th><th>Rule</th>' + subs.map(k => '<th title="' + esc(c.s[k].n) + '">' + k.replace(/^[A-Z]{2}-/, '') + '</th>').join('') + '</tr></thead><tbody>';
  const sorted = [...rows.values()].map(r => ({ r, d: ds(compute(r.h.rule, y)) })).sort((a, b) => a.d < b.d ? -1 : 1);
  sorted.forEach(({ r, d }) => t += '<tr><td>' + esc(r.h.name) + '<small> ' + esc(r.h.local) + ' · ' + d.slice(5) + '</small></td><td><code>' + esc(r.h.rule) + '</code></td>' + subs.map(k => r.set.has(k) ? '<td class="y">✓</td>' : '<td class="n">—</td>').join('') + '</tr>');
  t += '</tbody><tfoot><tr><th colspan="2">Total holidays ' + y + '</th>' + subs.map(k => '<th>' + holidays(cc, k, y).size + '</th>').join('') + '</tr></tfoot></table>';
  $('#matrix').innerHTML = t;
}

/* ---- SLA calculator ---- */
function calc() {
  const cc = st.cc, sub = st.sub, s0 = $('#sd').value, mode = $('#mode').value;
  if (!s0) return;
  const start = pd(s0); let end, from = start;
  if (mode === 'plus') {
    let n = Math.max(0, Math.min(5000, parseInt($('#nb').value, 10) || 0)); end = start;
    while (n > 0) { end = addD(end, 1); if (!isWE(end) && !holOn(cc, sub, end).length) n--; }
    from = addD(start, 1);
  } else { if (!$('#ed').value) return; end = pd($('#ed').value); }
  if (end < from) { $('#calcout').innerHTML = mode === 'plus' ? '<p>Target = start date: <b>' + ds(start) + '</b></p>' : '<p class="dim">End date is before start date.</p>'; return; }
  let cal = 0, we = 0, biz = 0; const skipped = [];
  for (let d = from; d <= end; d = addD(d, 1)) {
    cal++;
    if (isWE(d)) we++;
    else { const hs = holOn(cc, sub, d); if (hs.length) skipped.push([ds(d), hs]); else biz++; }
  }
  $('#calcout').innerHTML = '<div class="kpis"><div><b>' + cal + '</b>calendar days</div><div><b>' + we + '</b>weekend days</div><div class="a"><b>' + skipped.length + '</b>holidays excluded</div><div class="e"><b>' + biz + '</b>net business days</div></div>' +
    '<p>' + (mode === 'plus' ? 'SLA target completion: ' : 'Range end: ') + '<b class="sky">' + DOW[end.getUTCDay()] + ' ' + ds(end) + '</b> <span class="dim">(' + st.cc + (sub ? '/' + sub : '') + ', ' + ds(from) + ' → ' + ds(end) + ')</span></p>' +
    (skipped.length ? '<ul>' + skipped.map(([d, hs]) => '<li><code>' + d + '</code> ' + esc(hs.map(x => x.name).join(' / ')) + ' <span class="dim">' + esc(hs[0].scope) + '</span></li>').join('') + '</ul>' : '<p class="dim">No weekday holidays in range.</p>');
}

/* ---- Snippets ---- */
const SN = {
  'Node ESM': "// git clone https://github.com/Shadojus/open-holidays-calendar\nimport { holidaysForYear, addBusinessDays } from './open-holidays-calendar/src/index.mjs';\n\nconst list = holidaysForYear('DE', { year: 2026, subdivision: 'DE-BY' });\nconsole.log(list.map(h => h.date + ' ' + h.name));\nconsole.log(addBusinessDays('2026-12-18', 5, 'DE', { subdivision: 'DE-BY' }));",
  'CLI': "git clone https://github.com/Shadojus/open-holidays-calendar\ncd open-holidays-calendar\nnode src/cli.mjs holidays DE 2026 --subdivision DE-BY\nnode src/cli.mjs between 2026-12-18 2027-01-08 DE --subdivision DE-BY\nnode src/cli.mjs add 2026-12-18 5 DE --subdivision DE-BY",
  'HTTP REST': "# node src/server.mjs  (127.0.0.1:3000)\ncurl 'http://127.0.0.1:3000/v1/holidays/DE/2026?subdivision=DE-BY'\ncurl 'http://127.0.0.1:3000/v1/business-days/between?country=DE&subdivision=DE-BY&startDate=2026-12-18&endDate=2027-01-08'",
  'MCP stdio': '{\n  "mcpServers": {\n    "holidays": {\n      "command": "node",\n      "args": ["/path/to/open-holidays-calendar/src/mcp.mjs"]\n    }\n  }\n}',
  'Python': "# git clone https://github.com/Shadojus/open-holidays-calendar\n# pip install ./open-holidays-calendar/python\nfrom shadojus_holidays_calendar import holidays_for_year, add_business_days\n\nfor h in holidays_for_year('DE', year=2026, subdivision='DE-BY'):\n    print(h['date'], h['name'])\nprint(add_business_days('2026-12-18', 5, 'DE', subdivision='DE-BY'))"
};
function renderSnip(k) {
  $('#tabs').innerHTML = Object.keys(SN).map(n => '<button class="tab' + (n === k ? ' on' : '') + '" data-k="' + n + '">' + n + '</button>').join('');
  $('#code').textContent = SN[k]; $('#copy').dataset.k = k;
}

/* ---- Wire up ---- */
function all() { fillSel(); renderHeat(); renderMatrix(); calc(); }
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
  $('#mcc').innerHTML = ['DE', 'AT', 'CH', 'GB'].map(k => opt(k, k + ' · ' + C[k].n, k === 'DE')).join('');
  const t = ds(U(st.y, 12, 18)); $('#sd').value = t; $('#ed').value = ds(U(st.y + 1, 1, 8));
  all(); renderSnip('Node ESM');
  $('#cc').onchange = e => { st.cc = e.target.value; st.sub = ''; all(); };
  $('#sub').onchange = e => { st.sub = e.target.value; renderHeat(); calc(); };
  $('#yr').onchange = e => { st.y = +e.target.value; renderHeat(); renderMatrix(); };
  $('#mcc').onchange = renderMatrix;
  $('#heat').onmouseover = $('#heat').onclick = e => { const b = e.target.closest('.c'); if (b) inspect(b.dataset.d); };
  ['sd', 'ed', 'mode', 'nb'].forEach(i => $('#' + i).addEventListener('input', () => { $('#edw').hidden = $('#mode').value === 'plus'; $('#nbw').hidden = $('#mode').value !== 'plus'; calc(); }));
  $('#nbw').hidden = true;
  $('#tabs').onclick = e => { const b = e.target.closest('.tab'); if (b) renderSnip(b.dataset.k); };
  $('#copy').onclick = () => { const b = $('#copy'); (navigator.clipboard ? navigator.clipboard.writeText($('#code').textContent) : Promise.reject()).then(() => b.textContent = 'Copied', () => b.textContent = 'Select & copy'); setTimeout(() => b.textContent = 'Copy', 1500); };
});
if (typeof module !== 'undefined') module.exports = { easterWestern, easterOrthodox, compute, holidays, C };
