// build-scripts.js
import fs from 'fs';
import { execSync } from 'child_process';

const indexSource = fs.readFileSync('js/index.js', 'utf8');
const lines = indexSource.split('\n');

// Find where PortalDashboard starts
const portalIdx = lines.findIndex(line => line.includes('const PortalDashboard ='));
if (portalIdx === -1) {
  throw new Error('Could not find PortalDashboard in js/index.js');
}

const loginSource = [
  '// js/login.js - Split bundle for Login Gateway',
  ...lines.slice(0, portalIdx),
  '',
  '// Global Exposure for HTML Event Handlers',
  'window.LoginSystem = LoginSystem;',
  'window.ApiService = ApiService;',
  'window.SessionManager = SessionManager;',
  'window.AuthMemory = AuthMemory;',
  '',
  '$(document).ready(function () {',
  '  if ($("#login_form").length > 0) {',
  '    LoginSystem.init();',
  '  }',
  '});',
  ''
].join('\n');

fs.writeFileSync('js/login.js', loginSource);
console.log(`Generated js/login.js (${loginSource.length} bytes)`);

// Build minified bundles with esbuild or bun
try {
  execSync('npx esbuild js/login.js --minify --outfile=js/login.min.js', { stdio: 'inherit' });
  execSync('npx esbuild js/index.js --minify --outfile=js/index.min.js', { stdio: 'inherit' });
} catch (e) {
  execSync('bun build --minify js/login.js --outfile js/login.min.js', { stdio: 'inherit' });
  execSync('bun build --minify js/index.js --outfile js/index.min.js', { stdio: 'inherit' });
}

console.log('Build completed successfully.');

