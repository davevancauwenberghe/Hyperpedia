// Render the repository's vector mark and social preview; no production image library is
// required. Pass file names to render only those, for example `social-preview.png`.
// The social preview uses Georgia and the system sans-serif: render it on macOS or Windows,
// where those fonts exist, so the image matches the site.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
async function run() {
  const root = path.join(__dirname, '..');
  const read = (file) => fs.readFileSync(path.join(root, 'public', file), 'utf8');
  const targets = [
    ['app-icon.svg', 192, 192, 'icon-maskable-192.png'],
    ['app-icon.svg', 512, 512, 'icon-maskable-512.png'],
    ['app-icon.svg', 180, 180, 'apple-touch-icon.png'],
    ['social-preview.svg', 1200, 630, 'social-preview.png'],
  ].filter(([, , , filename]) => process.argv.length < 3 || process.argv.includes(filename));
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  });
  try {
    const page = await browser.newPage();
    for (const [source, width, height, filename] of targets) {
      await page.setViewportSize({ width, height });
      await page.setContent(
        `<style>html,body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${read(source)}`,
      );
      // Wait for web fonts, so the text renders in its final face.
      await page.evaluate('document.fonts.ready');
      await page.screenshot({ path: path.join(root, 'public', filename) });
      console.log(`Rendered ${filename} (${width}×${height})`);
    }
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
