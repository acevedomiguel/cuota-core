// Converts the app screenshots into the deployed AVIF/WebP pairs.
// Run from the repository root after scripts/capture-app-screenshots.mjs:
//   node scripts/build-site-images.mjs
import sharp from 'sharp';

const names = ['dashboard', 'analytics', 'mobile'];

for (const name of names) {
  const source = `site/assets/images/${name}.png`;
  const base = sharp(source);
  const { width, height } = await base.metadata();
  if (!width || !height) {
    throw new Error(`could not read dimensions of ${source}`);
  }
  await base.clone().avif({ quality: 60 }).toFile(`site/assets/images/${name}.avif`);
  await base.clone().webp({ quality: 85 }).toFile(`site/assets/images/${name}.webp`);
  console.log(`wrote ${name}.avif/.webp (${width}x${height})`);
}
