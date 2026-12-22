import { zipExtractModes } from './course-playground-language';
import { allowInZip } from './workspace';

describe('allowInZip (vite) khi extract zip playground', () => {
  const modes = zipExtractModes('vite-react');

  it('giữ package.json và source, bỏ node_modules/dist', () => {
    const paths = [
      'package.json',
      'src/App.tsx',
      'node_modules/react/index.js',
      'dist/index.html',
      '.git/config',
    ];
    expect(paths.filter((p) => allowInZip(p, modes))).toEqual(['package.json', 'src/App.tsx']);
  });

  it('giữ .env để Vite đọc VITE_* lúc build', () => {
    expect(allowInZip('.env', modes)).toBe(true);
    expect(allowInZip('.env.production', modes)).toBe(true);
    expect(allowInZip('node_modules/pkg/.env', modes)).toBe(false);
  });
});
