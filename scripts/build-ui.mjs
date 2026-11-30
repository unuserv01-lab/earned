// P0 UI check: the dashboard is a static page (no build step yet — the real
// React dashboard lands in P3). This script just proves the entry file exists.
import { statSync } from 'node:fs';

const file = new URL('../static/dashboard/index.html', import.meta.url);
const st = statSync(file);
console.log(`dashboard entry OK: ${st.size} bytes`);
