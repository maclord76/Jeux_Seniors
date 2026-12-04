/*
 * Vérifie le générateur des mots croisés et des mots fléchés : données, taille, croisements,
 * absence de mot parasite, grille d'un seul tenant, numérotation et cases définition.
 */
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

const games = {};
const context = {
  JS: {
    UI: {
      el: () => ({}),
      melanger: t => { const a = t.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
      choisir: t => t[Math.floor(Math.random() * t.length)]
    },
    Jeux: { register: g => { games[g.id] = g; } }
  }
};
context.window = context;
vm.createContext(context);
for (const f of ['js/data/mots.js', 'js/data/mots-croises.js', 'js/games/mots-croises.js', 'js/games/mots-fleches.js']) {
  vm.runInContext(fs.readFileSync(f, 'utf8'), context);
}
const { JS } = context;

/* Données */
let nbDefs = 0;
const themeParDefinition = new Map();
const cleDefinition = (mot, definition, court) => JSON.stringify([mot, definition, court]);
for (const [id, theme] of Object.entries(JS.Donnees.motsCroises)) {
  const vus = new Set();
  for (const [mot, def, court] of theme.mots) {
    const g = JS.Donnees.motEnGrille(mot);
    assert(g.length >= 3 && g.length <= 10, id + ' : longueur de ' + mot);
    assert(!vus.has(g), id + ' : doublon ' + mot);
    assert(def && def.length > 5, id + ' : définition de ' + mot);
    assert(court && court.length <= 26, id + ' : définition courte de ' + mot + ' (26 caractères au plus)');
    for (const texte of [def, court]) {
      assert(!JS.Donnees.motEnGrille(texte).includes(g), id + ' : la définition de ' + mot + ' contient le mot');
    }
    vus.add(g);
    const cle = cleDefinition(mot, def, court);
    if (!themeParDefinition.has(cle)) themeParDefinition.set(cle, id);
    nbDefs++;
  }
}

/* Grilles */
const bilan = [];
const progression = [
  [3, 6, 'initiale'], [3, 6, 'une'], [6, 8, 'initiale'], [6, 8, 'une'], [7, 10, 'aucune']
];
for (const [idJeu, fleches] of [['mots-croises', false], ['mots-fleches', true]]) {
  const jeu = games[idJeu];
  assert(jeu, idJeu + ' enregistré');
  assert.equal(jeu.niveauxMax, 10);
  let total = 0;
  for (let n = 1; n <= jeu.niveauxMax; n++) {
    const [nombre, longueurMax, tailleMax, aide, , { longueurMin = 3, avecTheme = true } = {}] = jeu.NIVEAUX[n - 1];
    assert.equal(nombre, n + 3);
    assert.equal(avecTheme, n % 2 === 1);
    assert.deepEqual([longueurMin, longueurMax, aide], progression[Math.floor((n - 1) / 2)]);
    const themesEligibles = avecTheme ? Object.entries(JS.Donnees.motsCroises).filter(([, theme]) => {
      const mots = theme.mots.map(([mot]) => JS.Donnees.motEnGrille(mot));
      return mots.filter(mot => mot.length >= longueurMin && mot.length <= longueurMax).length >= nombre;
    }).map(([id]) => id) : [];
    for (const idTheme of [null, ...themesEligibles]) {
      for (let e = 0; e < (idTheme ? 4 : 60); e++) {
        const p = jeu.genererGrille(n, idTheme);
        assert(p, idJeu + ' : grille niveau ' + n + ' thème ' + idTheme);
        total++;
        assert.equal(p.mots.length, nombre);
        assert(p.lignes <= tailleMax && p.colonnes <= tailleMax, 'taille');
        if (avecTheme) {
          assert(themesEligibles.includes(p.theme.id), 'thème éligible');
          if (idTheme) assert.equal(p.theme.id, idTheme, 'thème imposé');
          const definitions = new Set(JS.Donnees.motsCroises[p.theme.id].mots.map(m => cleDefinition(...m)));
          assert(p.mots.every(m => definitions.has(cleDefinition(m.mot, m.definition, m.court))), 'mots du thème');
        } else {
          assert.equal(p.theme, null, 'aucun thème affiché');
          const sources = new Set(p.mots.map(m => themeParDefinition.get(cleDefinition(m.mot, m.definition, m.court))));
          assert(!sources.has(undefined) && sources.size > 1, 'mots de plusieurs thèmes');
        }
        const L = (l, c) => (l >= 0 && l < p.lignes && c >= 0 && c < p.colonnes ? p.lettres[l][c] : null);
        // Lettres cohérentes et mots dans les bornes
        for (const m of p.mots) {
          assert(m.grille.length >= longueurMin && m.grille.length <= longueurMax);
          assert.equal(m.cases.length, m.grille.length);
          m.cases.forEach(([l, c], i) => assert.equal(p.lettres[l][c], m.grille[i]));
        }
        // Toute suite de 2 lettres ou plus est exactement un mot posé (pas de mot parasite).
        const attendus = new Set(p.mots.map(m => m.dir + m.l + ',' + m.c + ':' + m.grille));
        const trouves = new Set();
        for (let l = 0; l < p.lignes; l++) for (let c = 0; c < p.colonnes; c++) {
          if (!L(l, c)) continue;
          for (const [dir, dl, dc] of [['h', 0, 1], ['v', 1, 0]]) {
            if (L(l - dl, c - dc)) continue;
            let s = '', x = l, y = c;
            while (L(x, y)) { s += L(x, y); x += dl; y += dc; }
            if (s.length >= 2) trouves.add(dir + l + ',' + c + ':' + s);
          }
        }
        assert.deepEqual([...trouves].sort(), [...attendus].sort(), 'mots parasites');
        // Grille d'un seul tenant
        const depart = p.mots[0].cases[0];
        const vu = new Set([depart.join()]);
        const pile = [depart];
        while (pile.length) {
          const [l, c] = pile.pop();
          for (const [dl, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
            const k = [l + dl, c + dc].join();
            if (L(l + dl, c + dc) && !vu.has(k)) { vu.add(k); pile.push([l + dl, c + dc]); }
          }
        }
        assert.equal(vu.size, p.lettres.flat().filter(Boolean).length, 'connexe');
        // Numérotation : 1..k, dans l'ordre de lecture
        const debuts = [...new Set(p.mots.map(m => m.l + ',' + m.c))]
          .map(k => k.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        debuts.forEach(([l, c], i) => {
          p.mots.filter(m => m.l === l && m.c === c).forEach(m => assert.equal(m.numero, i + 1));
        });
        // Mots fléchés : case définition juste avant le mot, dans la grille, sans lettre, une par sens.
        if (fleches) {
          let nbDefsGrille = 0;
          for (const m of p.mots) {
            const [l, c] = m.caseDef;
            assert.equal(m.caseDef.join(), (m.dir === 'h' ? [m.l, m.c - 1] : [m.l - 1, m.c]).join(), 'case définition avant le mot');
            assert(l >= 0 && l < p.lignes && c >= 0 && c < p.colonnes, 'case définition dans la grille');
            assert.equal(p.lettres[l][c], null, 'pas de lettre dans une case définition');
            assert.equal(p.definitions.get(l + ',' + c)[m.dir], m, 'case définition enregistrée');
          }
          p.definitions.forEach(d => { nbDefsGrille += Object.keys(d).length; });
          assert.equal(nbDefsGrille, p.mots.length);
        }
      }
    }
  }
  bilan.push(total + ' grilles de ' + jeu.nom.toLowerCase());
}
console.log('OK : ' + Object.keys(JS.Donnees.motsCroises).length + ' thèmes, ' + nbDefs + ' mots avec définition longue et courte ; ' +
  bilan.join(' et ') + ', sans mot parasite, d\'un seul tenant et bien numérotées.');
