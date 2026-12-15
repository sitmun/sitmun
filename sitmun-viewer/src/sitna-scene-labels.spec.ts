import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const read = (relativePath: string): string =>
  readFileSync(path.join(process.cwd(), relativePath), 'utf8');

const readStrings = (relativePath: string): Record<string, string> =>
  existsSync(path.join(process.cwd(), relativePath))
    ? JSON.parse(read(relativePath).replace(/^\uFEFF/, ''))
    : {};

const sceneKeys = [
  ...read('node_modules/api-sitna/TC/control/Scenes.js').matchAll(
    /getLocaleString\("(scene\.[^"]+)"\)/g
  ),
  ...read('node_modules/api-sitna/TC/templates/tc-ctl-scenes.mjs').matchAll(
    /"i18n"\)\.call\(\w+,"(scene\.[^"]+)"/g
  )
].map((match) => match[1]);

const locales = (
  JSON.parse(read('src/assets/config/app-config.json')) as {
    languages: { locale: string }[];
  }
).languages.map((language) => language.locale);

// SITNA loads its own resources/<locale>.json, then the map style's, which wins.
describe('SITNA 3D Scenes labels', () => {
  it('reads the point size title and the point colour choices', () => {
    expect(sceneKeys).toEqual(
      expect.arrayContaining([
        'scene.point.size',
        'scene.point.style.rgb',
        'scene.point.style.classification',
        'scene.point.style.height'
      ])
    );
  });

  it.each(locales)('has every label in %s', (locale) => {
    const strings = {
      ...readStrings(`node_modules/api-sitna/resources/${locale}.json`),
      ...readStrings(
        `src/assets/map-styles/sitmun-base/resources/${locale}.json`
      )
    };
    expect(sceneKeys.filter((key) => !strings[key])).toEqual([]);
  });
});
