import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '../..');
const script = join(root, 'tools/bin/check_template_deprecations.mjs');
// The fixture borrows Angular, Material and AG Grid from the admin app's node_modules.
const admin = join(root, 'sitmun-admin');

const component = `
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { AgGridAngular } from '@ag-grid-community/angular';

/** @deprecated use app-next */
@Component({ selector: 'app-child', template: '' })
export class Child {
  /** @deprecated use next */
  @Input() old = '';
  @Input() next = '';
  /** @deprecated use changed */
  @Output() oldChange = new EventEmitter<void>();
}

@Component({
  selector: 'app-root',
  imports: [Child, MatButton, AgGridAngular],
  template: \`
    <app-child [old]="label" next="x" (oldChange)="go()"></app-child>
    <app-child old="static"></app-child>
    <p>{{ legacy }}</p>
    @if (legacyCheck()) { <span>y</span> }
    <ag-grid-angular [suppressCopyRowsToClipboard]="true" [rowData]="[]"></ag-grid-angular>
    <button mat-button (click)="go()">b</button>
  \`,
})
export class Root {
  label = 'a';
  /** @deprecated use label */
  legacy = 'b';
  /** @deprecated use isOk */
  legacyCheck() { return true; }
  go() {}
}
`;

test('reports deprecated inputs, outputs, components and members used in templates', {skip: !existsSync(join(admin, 'node_modules'))}, () => {
  const dir = mkdtempSync(join(admin, '.template-deprecations-'));
  try {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), '{"private":true}');
    writeFileSync(join(dir, 'tsconfig.app.json'), JSON.stringify({extends: '../tsconfig.json', files: ['src/main.ts']}));
    writeFileSync(join(dir, 'src/main.ts'), component);

    const run = spawnSync(process.execPath, [script, dir], {cwd: dir, encoding: 'utf8'});
    const found = run.stdout.trim().split('\n').map((line) => line.replace(/^src\/main\.ts:\d+\s+/, '')).sort();

    assert.equal(run.status, 1, run.stderr);
    assert.deepEqual(found, [
      'binds input `old`: use next',
      'binds input `suppressCopyRowsToClipboard`: v32.2 Use `rowSelection.copySelectedRows` instead.',
      'listens to `oldChange`: use changed',
      'reads `legacy`: use label',
      'reads `legacyCheck`: use isOk',
      'sets input `old`: use next',
      'uses `app-child`: use app-next',
      'uses `app-child`: use app-next',
    ].sort());
    assert.match(run.stderr, /8 uses of deprecated APIs in 2 templates/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
