import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const rootPackage = JSON.parse(await readFile('package.json', 'utf8'));
const platforms = [
  'darwin-x64',
  'darwin-arm64',
  'linux-x64-gnu',
  'linux-arm64-gnu',
  'linux-x64-musl',
  'linux-arm64-musl',
  'win32-x64-msvc',
];

for (const platform of platforms) {
  const directory = join('npm', platform);
  const platformPackage = JSON.parse(
    await readFile(join(directory, 'package.json'), 'utf8'),
  );
  const expectedName = `${rootPackage.name}-${platform}`;

  if (platformPackage.name !== expectedName) {
    throw new Error(
      `${directory}/package.json has name ${platformPackage.name}; expected ${expectedName}`,
    );
  }

  if (platformPackage.version !== rootPackage.version) {
    throw new Error(
      `${expectedName} has version ${platformPackage.version}; expected ${rootPackage.version}`,
    );
  }

  await access(join(directory, `${rootPackage.napi.name}.${platform}.node`));
}

console.log(`Verified ${platforms.length} platform packages.`);
