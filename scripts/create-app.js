#!/usr/bin/env node
const { spawn } = require('child_process');
const path = require('path');

// Simple helper to create a new Next.js app inside apps/ using pnpm create
// Usage: node scripts/create-app.js <app-name> [-- --flags]

function usage() {
  console.log('Usage: pnpm create:app -- <app-name> [-- --flags]');
  console.log('Example: pnpm create:app -- my-app -- --template app-router --typescript');
}

const argsRaw = process.argv.slice(2);
// npm/pnpm when forwarding args will often insert a leading '--'. Remove it.
let args = argsRaw[0] === '--' ? argsRaw.slice(1) : argsRaw;

// If no args provided, run interactively and ask for the app name and optional flags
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
  // interactive mode
  (async () => {
    const name = await promptForInput('App name (will be created under apps/): ');
    if (!name) {
      console.log('No name provided; aborting.');
      process.exit(0);
    }
    const flags = await promptForInput('Additional create flags (e.g. --template app-router --typescript) or leave blank: ');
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

// main entry when args already exist
function run() {

// Allow passing a --dry-run flag as a first arg to only print the command
const dryRunIndex = args.indexOf('--dry-run');
const dryRun = dryRunIndex !== -1;
if (dryRun) args.splice(dryRunIndex, 1);

// Look for a `--` separator which indicates flags for the created app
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
// destination directory under apps/
const dest = path.join(process.cwd(), 'apps', appName);

// Build pnpm create command: pnpm create next-app apps/<app-name> -- <flags>
const cmd = 'pnpm';
const fullArgs = ['create', 'next-app', dest, '--', ...appArgs];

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

  // After successful creation, update layout and configs to match monorepo conventions
  (async function postInstall() {
    try {
      const fs = require('fs').promises;
      const path = require('path');

      const appRoot = dest;

      // 1) Update tsconfig.json if present (or create a new one)
      const tsconfigPath = path.join(appRoot, 'tsconfig.json');
      const tsconfig = {
        extends: '@repo/typescript-config/nextjs.json',
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@/*': ['./*'],
            '@repo/ui/*': ['../../packages/ui/src/*'],
          },
          plugins: [{ name: 'next' }],
        },
        include: ['**/*.ts', '**/*.tsx', 'next-env.d.ts', 'next.config.js', '.next/types/**/*.ts'],
        exclude: ['node_modules'],
      };

      await fs.writeFile(tsconfigPath, JSON.stringify(tsconfig, null, 2), 'utf8');

      // 2) Write next.config.js with transpilePackages
      const nextConfigJsPath = path.join(appRoot, 'next.config.js');
      const nextConfigTsPath = path.join(appRoot, 'next.config.ts');
  const nextConfigContent = '/** @type {import(\'next\').NextConfig} */\nconst nextConfig = {\n  transpilePackages: ["@repo/ui"],\n};\n\nexport default nextConfig;\n';

      // Prefer .ts if it already exists, otherwise write .js
      const useTs = await (async () => {
        try {
          await fs.access(nextConfigTsPath);
          return true;
        } catch (e) {
          return false;
        }
      })();

      if (useTs) {
  await fs.writeFile(nextConfigTsPath, 'import { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  transpilePackages: ["@repo/ui"],\n};\n\nexport default nextConfig;\n', 'utf8');
      } else {
        await fs.writeFile(nextConfigJsPath, nextConfigContent, 'utf8');
      }

      // 3) Update app/layout.tsx to import shared UI styles and local fonts
      const layoutPath = path.join(appRoot, 'app', 'layout.tsx');
      const layoutContent =
        'import type { Metadata } from "next";\n' +
        'import { Inter } from "next/font/google"";\n' +
        'import "@repo/ui/styles/globals.css";\n\n' +
        'const inter = Inter({ subsets: ["latin"] });\n\n' +
        'export const metadata: Metadata = {\n' +
        '  title: "Create Next App",\n' +
        '  description: "Generated by create next app",\n' +
        '};\n\n' +
        'export default function RootLayout({\n' +
        '  children,\n' +
        '}: Readonly<{\n' +
        '  children: React.ReactNode;\n' +
        '}>) {\n' +
        '  return (\n' +
        '    <html lang="en">\n' +
        '      <body className={inter.className}>\n' +
        '        {children}\n' +
        '      </body>\n' +
        '    </html>\n' +
        '  );\n' +
        '}\n';

      // Ensure app directory exists
      try {
        await fs.access(path.join(appRoot, 'app'));
        await fs.writeFile(layoutPath, layoutContent, 'utf8');
      } catch (e) {
        // If no app directory (old pages router), try creating a simple _app or skip
        console.log('No app/ directory found in created project; skipping layout update.');
      }

      // 4) Update created app's package.json to include workspace deps
      try {
        const pkgPath = path.join(appRoot, 'package.json');
        const pkgText = await fs.readFile(pkgPath, 'utf8');
        const pkg = JSON.parse(pkgText);
        pkg.dependencies = pkg.dependencies || {};
        pkg.devDependencies = pkg.devDependencies || {};
        // Add workspace links
        pkg.dependencies['@repo/ui'] = 'workspace:*';
        pkg.devDependencies['@repo/typescript-config'] = 'workspace:*';
        await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2), 'utf8');

        // Run pnpm install at repo root to link workspace packages
        const rootCmd = 'pnpm';
        const rootArgs = ['install'];
        const installProc = spawn(rootCmd, rootArgs, { stdio: 'inherit', shell: true });
        await new Promise((resolve, reject) => {
          installProc.on('close', (c) => (c === 0 ? resolve() : reject(new Error('pnpm install failed'))));
        });
      } catch (e) {
        console.log('No package.json found in created app; skipping dependency wiring.');
      }

      // 4) Add @repo/ui workspace dependency to the app's package.json if it exists
      try {
        const pkgPath = path.join(appRoot, 'package.json');
        const pkgRaw = await fs.readFile(pkgPath, 'utf8');
        const pkg = JSON.parse(pkgRaw);
        pkg.dependencies = pkg.dependencies || {};
        if (!pkg.dependencies['@repo/ui']) {
          pkg.dependencies['@repo/ui'] = 'workspace:*';
          await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2), 'utf8');
          console.log('Added @repo/ui workspace dependency to new app package.json');
          // Run pnpm install at repo root to link the workspace packages
          const install = require('child_process').spawnSync('pnpm', ['install'], { stdio: 'inherit', shell: true });
          if (install.status !== 0) {
            console.warn('pnpm install failed; you may need to run pnpm install manually');
          }
        }
      } catch (err) {
        // Ignore missing package.json
      }

      console.log('Post-install: updated tsconfig, next.config, and app/layout.tsx (if present).');
      process.exit(0);
    } catch (err) {
      console.error('Post-install update failed:', err);
      process.exit(0);
    }
  })();
  });
}
