import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..');
const DEVELOPMENT = 'src/environments/environment.ts';

type FileReplacement = { replace: string; with: string };

function dockerDevEnvironmentFile(): string {
  const angular = JSON.parse(
    readFileSync(path.join(ROOT, 'angular.json'), 'utf8')
  );
  const replacements: FileReplacement[] =
    angular.projects['viewer-app'].architect.build.configurations['docker-dev']
      .fileReplacements ?? [];
  return (
    replacements.find((r) => r.replace === DEVELOPMENT)?.with ?? DEVELOPMENT
  );
}

describe('docker-dev build environment', () => {
  it('calls the backend on the origin and base path that serve the app', async () => {
    const base = document.createElement('base');
    base.href = 'http://sitmun.test:9100/sitmun/viewer/';
    document.head.append(base);

    const { environment } = await import(
      path.join(ROOT, dockerDevEnvironmentFile())
    );

    expect(new URL(environment.apiUrl, document.baseURI).href).toBe(
      'http://sitmun.test:9100/sitmun/backend'
    );
    base.remove();
  });
});
