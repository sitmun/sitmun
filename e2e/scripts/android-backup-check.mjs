#!/usr/bin/env node
/**
 * Fails unless a built Capacitor Android project keeps app data out of backups (#641):
 * the merged manifest sets allowBackup="false" (cloud backup) and points dataExtractionRules
 * at a file that excludes every domain from cloud backup and device-to-device transfer, which
 * Android 12+ still allows when allowBackup is false.
 *
 * Usage: node e2e/scripts/android-backup-check.mjs <android project dir> [variant]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];

function findMergedManifest(androidDir, variant) {
  const base = join(androidDir, 'app', 'build', 'intermediates', 'merged_manifest', variant);
  const stack = [base];
  while (stack.length) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.name === 'AndroidManifest.xml') return path;
    }
  }
  throw new Error(`No merged ${variant} manifest under ${base}; run assemble first`);
}

function attribute(xml, name) {
  return xml.match(new RegExp(`<application\\b[^>]*\\bandroid:${name}="([^"]*)"`))?.[1];
}

export function assertBackupDisabled(androidDir, variant = 'debug') {
  const manifestPath = findMergedManifest(androidDir, variant);
  const manifest = readFileSync(manifestPath, 'utf8');
  const problems = [];
  const allowBackup = attribute(manifest, 'allowBackup');
  if (allowBackup !== 'false') problems.push(`allowBackup is ${allowBackup ?? 'unset'}, want false`);

  const rulesRef = attribute(manifest, 'dataExtractionRules');
  const rulesName = rulesRef?.match(/^@xml\/(.+)$/)?.[1];
  if (!rulesName) {
    problems.push(`dataExtractionRules is ${rulesRef ?? 'unset'}, want @xml/<file>`);
  } else {
    const rulesPath = join(androidDir, 'app', 'src', 'main', 'res', 'xml', `${rulesName}.xml`);
    const rules = existsSync(rulesPath) ? readFileSync(rulesPath, 'utf8') : '';
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = rules.match(new RegExp(`<${section}\\b[^>]*>([\\s\\S]*?)</${section}>`))?.[1] ?? '';
      const missing = DOMAINS.filter((d) => !new RegExp(`<exclude\\b[^>]*domain="${d}"`).test(body));
      if (missing.length) problems.push(`${rulesPath} <${section}> does not exclude: ${missing.join(', ')}`);
    }
  }
  if (problems.length) {
    throw new Error(`Android backup check failed for ${manifestPath}:\n  - ${problems.join('\n  - ')}`);
  }
  console.error(`[android-backup-check] OK: ${manifestPath}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertBackupDisabled(resolve(process.argv[2] ?? '.'), process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
