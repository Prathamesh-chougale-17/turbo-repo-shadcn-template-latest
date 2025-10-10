#!/usr/bin/env node
const { spawn } = require('child_process');
const path = require('path');

function usage() {
  console.log('Usage: pnpm create:vite -- <app-name> [-- --flags]');
  console.log('Example: pnpm create:vite -- my-vite -- --template react-ts');
}

const argsRaw = process.argv.slice(2);
let args = argsRaw[0] === '--' ? argsRaw.slice(1) : argsRaw;

async function promptForInput(prompt) {
  return new Promise((resolve) => {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

if (args.length === 0) {
  (async () => {
    const name = await promptForInput('Vite app name (will be created under apps/): ');
    if (!name) {
      console.log('No name provided; aborting.');
      process.exit(0);
    }
    const flags = await promptForInput('Additional create flags (e.g. --template react-ts) or leave blank: ');
    const parsedFlags = flags ? flags.split(/\s+/).filter(Boolean) : [];
    args = [name, '--', ...parsedFlags];
    run();
  })();
} else if (args[0] === '--help' || args[0] === '-h') {
  usage();
  process.exit(0);
} else {
  run();
}

function run() {
  const dryRunIndex = args.indexOf('--dry-run');
  const dryRun = dryRunIndex !== -1;
  if (dryRun) args.splice(dryRunIndex, 1);

  let separatorIndex = args.indexOf('--');
  let appArgs = [];
  let createArgs = args;
  if (separatorIndex !== -1) {
    createArgs = args.slice(0, separatorIndex);
    appArgs = args.slice(separatorIndex + 1);
  }

  if (createArgs.length === 0) {
    console.error('Error: app name is required.');
    usage();
    process.exit(1);
  }

  const appName = createArgs[0];
  const destRelative = path.posix.join('apps', appName);
  const dest = path.join(process.cwd(), 'apps', appName);

  // pnpm create vite@latest <relative-dest> -- <flags>
  const cmd = 'pnpm';
  const fullArgs = ['create', 'vite@latest', destRelative, '--', ...appArgs];

  if (dryRun) {
    console.log('Dry run:');
    console.log(`${cmd} ${fullArgs.map(a => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);
    process.exit(0);
  }

  const proc = spawn(cmd, fullArgs, { stdio: 'inherit', shell: true });
  proc.on('close', (code) => {
    if (code !== 0) {
      process.exit(code);
      return;
    }

    (async function postInstall() {
      try {
        const fsSync = require('fs');
        if (!fsSync.existsSync(dest)) {
          console.log('Created app folder not found; skipping post-install updates.');
          process.exit(0);
        }
        const fs = require('fs').promises;

        const appRoot = dest;

        // write the tsconfig the user requested
        const tsconfigPath = path.join(appRoot, 'tsconfig.json');
        const tsconfig = {
          extends: '@repo/typescript-config/react-library.json',
          files: [],
          references: [
            { path: './tsconfig.app.json' },
            { path: './tsconfig.node.json' }
          ],
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '@/*': ['./*'],
              '@repo/ui/*': ['../../packages/ui/src/*']
            }
          }
        };
        await fs.writeFile(tsconfigPath, JSON.stringify(tsconfig, null, 2), 'utf8');

        // write tsconfig.app.json exactly as provided
        const tsconfigApp = {
          compilerOptions: {
            tsBuildInfoFile: './node_modules/.tmp/tsconfig.app.tsbuildinfo',
            target: 'ES2022',
            useDefineForClassFields: true,
            lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            module: 'ESNext',
            skipLibCheck: true,
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            verbatimModuleSyntax: true,
            moduleDetection: 'force',
            noEmit: true,
            jsx: 'react-jsx',
            baseUrl: '.',
            paths: {
              '@/*': ['./src/*'],
              '@repo/ui/*': ['../../packages/ui/src/*']
            },
            strict: true,
            noUnusedLocals: true,
            noUnusedParameters: true,
            erasableSyntaxOnly: true,
            noFallthroughCasesInSwitch: true,
            noUncheckedSideEffectImports: true
          },
          include: ['src']
        };
        const tsconfigAppPath = path.join(appRoot, 'tsconfig.app.json');
        await fs.writeFile(tsconfigAppPath, JSON.stringify(tsconfigApp, null, 2), 'utf8');

        // Update package.json in created app
        try {
          const pkgPath = path.join(appRoot, 'package.json');
          const pkgText = await fs.readFile(pkgPath, 'utf8');
          const pkg = JSON.parse(pkgText);
          pkg.dependencies = pkg.dependencies || {};
          pkg.devDependencies = pkg.devDependencies || {};
          pkg.dependencies['@repo/ui'] = 'workspace:*';
          pkg.devDependencies['@repo/typescript-config'] = 'workspace:*';
          await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2), 'utf8');

          // Install tailwind and plugin and types in the created app (app-local)
          console.log('Installing tailwind and plugins in created app...');
          const appInstall = spawn('pnpm', ['add', '-D', 'tailwindcss@^4.1.13', '@tailwindcss/vite@^4.1.13', '@types/node@^22.15.3'], { cwd: appRoot, stdio: 'inherit', shell: true });
          await new Promise((resolve, reject) => {
            appInstall.on('close', (c) => (c === 0 ? resolve() : reject(new Error('pnpm add in app failed'))));
          });

          // write vite.config.ts in the created app
          const viteConfig = `import { defineConfig } from 'vite'\nimport react from '@vitejs/plugin-react-swc'\nimport path from \"path\"\nimport tailwindcss from \"@tailwindcss/vite\"\n\nexport default defineConfig({\n  plugins: [react(), tailwindcss()],\n  resolve: {\n    alias: {\n      \"@\": path.resolve(__dirname, \"./src\"),\n    },\n  },\n})\n`;
          await fs.writeFile(path.join(appRoot, 'vite.config.ts'), viteConfig, 'utf8');

          // overwrite src/main.tsx to import @repo/ui styles
          const mainTsx = `import { StrictMode } from 'react'\nimport { createRoot } from 'react-dom/client'\nimport App from './App.tsx'\nimport "@repo/ui/styles/globals.css"\n\ncreateRoot(document.getElementById('root')!).render(\n  <StrictMode>\n    <App />\n  </StrictMode>,\n)\n`;
          try {
            await fs.writeFile(path.join(appRoot, 'src', 'main.tsx'), mainTsx, 'utf8');
          } catch (e) {
            // ignore if src/main.tsx not present
          }

          // Run pnpm install at repo root to link workspace packages
          const installProc = spawn('pnpm', ['install'], { stdio: 'inherit', shell: true });
          await new Promise((resolve, reject) => {
            installProc.on('close', (c) => (c === 0 ? resolve() : reject(new Error('pnpm install failed'))));
          });
        } catch (e) {
          console.log('No package.json found in created Vite app; skipping dependency wiring.');
        }

        console.log('Vite app created and workspace dependencies wired.');
        process.exit(0);
      } catch (err) {
        console.error('Post-install for Vite failed:', err);
        process.exit(0);
      }
    })();
  });
}
