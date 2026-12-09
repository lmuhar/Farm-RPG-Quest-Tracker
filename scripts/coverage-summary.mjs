// Prints the overall coverage as a markdown table (used for the CI job summary).
import { readFileSync } from 'node:fs';

const { total } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const keys = ['lines', 'statements', 'functions', 'branches'];
console.log('### Test coverage\n');
console.log('| Lines | Statements | Functions | Branches |');
console.log('|---|---|---|---|');
console.log(`| ${keys.map((k) => `${total[k].pct}%`).join(' | ')} |`);
