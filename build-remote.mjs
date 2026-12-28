import { compile } from 'tailwindcss';
import { readFileSync, writeFileSync } from 'node:fs';
const sheet = readFileSync(new URL(import.meta.resolve('tailwindcss/index.css')), 'utf8');
const html = ['public/remote.html','public/remote-assets/tv.js'].map(file=>readFileSync(file,'utf8')).join('\n');
const builder = await compile(sheet);
const classes = [...html.matchAll(/(?:class=|className\s*=\s*)["']([^"']+)["']/g)].flatMap(m => m[1].split(/\s+/));
writeFileSync('public/remote-assets/utilities.css', builder.build(classes));
