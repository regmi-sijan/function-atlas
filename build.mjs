// Packs everything into one HTML file that opens in any browser, with nothing to install.
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const names = { 'calohistviewer': 'CaloHistViewer (Python)', 'geant4-calorimeter': 'Calorimeter simulation (Geant4 C++ and Python)', 'mixed-pipeline': 'Mixed-language demo (all nine)' };
const read = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => { const p = path.join(dir, e.name); return e.isDirectory() ? read(p, base) : [{ path: path.relative(base, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') }]; });
const examples = Object.entries(names).map(([dir, name]) => ({ name, files: read('examples/' + dir).filter(f => f.text.trim()) }));
const js = (await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'inline' })).outputFiles[0].text;
const safe = s => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*EXAMPLES*/', () => JSON.stringify(examples).replace(/</g, '\\u003c')).replace('/*APP*/', () => safe(js));
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/function-atlas.html', html);
console.log('dist/function-atlas.html', (html.length / 1024).toFixed(0) + ' KB');
