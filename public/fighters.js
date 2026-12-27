// Številka lika v igri, oznaka slike in ime. Echo liki imajo »e«.
// Vrstni red določa mesto ikone v icons/stock.webp: po spremembi poženi tools/fighter-art.py.
const BASE = `1 mario Mario|2 donkey Donkey Kong|3 link Link|4 samus Samus|4e samusd Dark Samus|5 yoshi Yoshi|6 kirby Kirby|7 fox Fox|8 pikachu Pikachu|9 luigi Luigi|10 ness Ness|11 captain Captain Falcon|12 purin Jigglypuff|13 peach Peach|13e daisy Daisy|14 koopa Bowser|15 ice_climber Ice Climbers|16 sheik Sheik|17 zelda Zelda|18 mariod Dr. Mario|19 pichu Pichu|20 falco Falco|21 marth Marth|21e lucina Lucina|22 younglink Young Link|23 ganon Ganondorf|24 mewtwo Mewtwo|25 roy Roy|25e chrom Chrom|26 gamewatch Mr. Game & Watch|27 metaknight Meta Knight|28 pit Pit|28e pitb Dark Pit|29 szerosuit Zero Suit Samus|30 wario Wario|31 snake Snake|32 ike Ike|33 ptrainer Pokémon Trainer|36 diddy Diddy Kong|37 lucas Lucas|38 sonic Sonic|39 dedede King Dedede|40 pikmin Olimar|41 lucario Lucario|42 robot R.O.B.|43 toonlink Toon Link|44 wolf Wolf|45 murabito Villager|46 rockman Mega Man|47 wiifit Wii Fit Trainer|48 rosetta Rosalina & Luma|49 littlemac Little Mac|50 gekkouga Greninja|51 miifighter Mii Brawler|52 miiswordsman Mii Swordfighter|53 miigunner Mii Gunner|54 palutena Palutena|55 pacman Pac-Man|56 reflet Robin|57 shulk Shulk|58 koopajr Bowser Jr.|59 duckhunt Duck Hunt|60 ryu Ryu|60e ken Ken|61 cloud Cloud|62 kamui Corrin|63 bayonetta Bayonetta|64 inkling Inkling|65 ridley Ridley|66 simon Simon|66e richter Richter|67 krool King K. Rool|68 shizue Isabelle|69 gaogaen Incineroar`;
const DLC = `70 packun Piranha Plant|71 jack Joker|72 brave Hero|73 buddy Banjo & Kazooie|74 dolly Terry|75 master Byleth|76 tantan Min Min|77 pickel Steve|78 edge Sephiroth|79 eflame Pyra/Mythra|81 demon Kazuya|82 trail Sora`;
const parse = (s, dlc) => s.split('|').map(x => {
  const [, num, id, name] = /^(\S+) (\S+) (.+)$/.exec(x);
  return { num, id, name, dlc };
});
export const FIGHTERS = [...parse(BASE, false), ...parse(DLC, true)];

const byName = new Map(FIGHTERS.map((f, i) => [f.name, { ...f, i }]));
const lastRow = Math.ceil(FIGHTERS.length / 10) - 1;
/** Majhna ikona. Ime je vedno zapisano zraven, zato je za bralnike zaslona skrita. */
export function icon(name) {
  const f = byName.get(name);
  return f ? `<i class="ic" aria-hidden="true" style="background-position:${(f.i % 10) * 100 / 9}% ${Math.floor(f.i / 10) * 100 / lastRow}%"></i>` : '';
}
export const numberOf = name => byName.get(name)?.num ?? '?';
export const artOf = name => byName.has(name) ? `art/${byName.get(name).id}.webp` : null;
