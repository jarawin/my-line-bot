#!/usr/bin/env bun
import { spawnSync } from 'child_process';

const CONFIGS = ['fly.v1.toml', 'fly.v2.toml', 'fly.v3.toml', 'fly.v5.toml'];

for (const cfg of CONFIGS) {
    const appMatch = Bun.file(cfg);
    const text = await appMatch.text();
    const app = text.match(/^app\s*=\s*'(.+?)'/m)?.[1] ?? cfg;

    console.log(`\n▶ Deploying ${app} (${cfg})...`);

    const result = spawnSync('flyctl', ['deploy', '--config', cfg, '--ha=false'], {
        stdio: 'inherit',
        encoding: 'utf-8',
    });

    if (result.status !== 0) {
        console.error(`❌ Failed to deploy ${app}`);
        process.exit(result.status ?? 1);
    }

    console.log(`✅ ${app} done`);
}

console.log('\n🎉 All apps deployed!');
