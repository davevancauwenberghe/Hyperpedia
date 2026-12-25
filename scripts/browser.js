// Shared launcher for the browser regression checks. BROWSER_ENGINE chooses the
// engine: chromium (default), firefox or webkit, the engine of Safari.
// BROWSER_EXECUTABLE only applies to Chromium, for example the runner's own Chrome.
const playwright = require('playwright');

const ENGINES = ['chromium', 'firefox', 'webkit'];
const engine = process.env.BROWSER_ENGINE || 'chromium';
if (!ENGINES.includes(engine))
  throw new Error(`BROWSER_ENGINE must be one of: ${ENGINES.join(', ')}.`);

const CHROMIUM_ARGS = ['--no-sandbox', '--disable-dev-shm-usage'];
const SOFTWARE_GL_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
];

function launchBrowser({ softwareGl = false } = {}) {
  console.log(`Browser engine: ${engine}`);
  if (engine !== 'chromium') return playwright[engine].launch({ headless: true });
  return playwright.chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    args: softwareGl ? [...CHROMIUM_ARGS, ...SOFTWARE_GL_ARGS] : CHROMIUM_ARGS,
  });
}

module.exports = { ENGINES, engine, launchBrowser };
