import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { urls } from '../ports.mjs';

/**
 * H2 end-to-end changelog. Liquibase resolves includes from the changelog file
 * or the Spring classpath, so the wrapper and the test changelog sit in one directory.
 */
export function writeH2Changelog(stackRoot, options = {}) {
  const testDir = join(
    stackRoot,
    'sitmun-backend/src/test/resources/db/changelog-test',
  );
  const fixtures = [
    '20_menorca_solrustic_mia_e2e.yaml',
    '30_tree_node_removed_style_e2e.yaml',
    '40_task_ui_schema_e2e.yaml',
  ];
  for (const file of [testDir, ...fixtures.map((name) => join(stackRoot, 'e2e/fixtures', name))]) {
    if (!existsSync(file)) {
      throw new Error(`Liquibase changelog missing at ${file}`);
    }
  }
  const dir = join(stackRoot, 'build', 'e2e-changelog');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(testDir, join(dir, 'changelog-test'), { recursive: true });
  for (const name of fixtures) cpSync(join(stackRoot, 'e2e/fixtures', name), join(dir, name));
  const wrapper = join(dir, 'db.changelog-e2e.yaml');
  const lines = [
    'databaseChangeLog:',
    '  - property:',
    '      name: e2eWmsStubUrl',
    `      value: ${urls.wmsStub}/wms`,
    '  - include:',
    '      file: changelog-test/db.changelog-master.yaml',
    '      relativeToChangelogFile: true',
  ];
  if (options.firstRun) {
    lines.push(
      '  - changeSet:',
      '      id: e2e-first-run-available',
      '      author: sitmun',
      '      changes:',
      '        - sql:',
      "            sql: \"UPDATE stm_user SET use_pwd = NULL WHERE use_user = 'admin'\"",
    );
  }
  for (const name of fixtures) {
    lines.push('  - include:', `      file: ${name}`, '      relativeToChangelogFile: true');
  }
  lines.push('');
  writeFileSync(wrapper, lines.join('\n'));
  return wrapper;
}
