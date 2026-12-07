import { randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import {
    closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, createWriteStream,
} from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { build } from 'vite';
import { mailSink } from './mail.js';
import { baseUrl, fixture, output, phpOptions, preflight, root, runtime, smtpPort, specs } from './runtime.js';

const current = resolve(output, 'current');
const [command, ...options] = process.argv.slice(2);

function lock(path) {
    const file = openSync(path, 'wx');
    writeFileSync(file, String(process.pid));
    closeSync(file);
    return () => unlinkSync(path);
}

function preparedRun() {
    return runtime(readFileSync(current, 'utf8').trim());
}

async function prepare() {
    const unlock = lock(resolve(output, 'runtime.lock'));
    try {
        const id = randomBytes(12).toString('hex');
        const dir = resolve(output, id);
        mkdirSync(resolve(dir, 'storage/framework/views'), { recursive: true });
        mkdirSync(resolve(dir, 'storage/logs'), { recursive: true });
        writeFileSync(resolve(dir, 'state.json'), JSON.stringify({
            id, owner: randomBytes(32).toString('hex'), fixturePassword: 'Qa!9-' + randomBytes(16).toString('hex'),
        }), { flag: 'wx' });
        writeFileSync(resolve(dir, 'room-sense.sqlite'), '', { flag: 'wx' });
        writeFileSync(resolve(dir, 'mail.jsonl'), '', { flag: 'wx' });
        const run = runtime(id);
        const database = fixture(run, 'initialize');

        // Read only the real application's source and test-specific Vite environment.
        for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
        process.env.VITE_PUSHER_APP_KEY = 'roomsense-e2e-offline';
        await build({ envDir: dir, build: { outDir: 'public/build-e2e' } });
        if (!existsSync(resolve(root, 'public/build-e2e/manifest.json'))) {
            throw new Error('The E2E Vite manifest was not built.');
        }
        writeFileSync(current, id);
        console.log(JSON.stringify({ id, ...database }, null, 2));
    } finally {
        unlock();
    }
}

function onInterrupt(callback) {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, callback);
    return () => {
        for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, callback);
    };
}

function finished(child) {
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) => resolve(code ?? 1));
    });
}

async function serve() {
    const unlock = lock(resolve(output, 'runtime.lock'));
    let server;
    let php;
    let detach = () => {};
    try {
        const run = preparedRun();
        fixture(run, 'check');
        server = mailSink(run.mail);
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(smtpPort, '127.0.0.1', resolve);
        });
        php = spawn('php', [...phpOptions, '-S', '127.0.0.1:18085', '-t', 'public', 'cypress/runtime/router.php'], {
            cwd: root, env: run.env, stdio: 'inherit',
        });
        const exit = finished(php);
        let stopped = false;
        detach = onInterrupt(() => { stopped = true; php.kill(); });
        console.log(`Room Sense ${baseUrl} | SMTP catcher 127.0.0.1:${smtpPort} | run ${run.id}`);
        const code = await exit;
        if (!stopped && code !== 0) throw new Error(`Room Sense PHP server stopped with exit code ${code}.`);
    } finally {
        detach();
        server?.close();
        unlock();
    }
}

async function cypress() {
    const mode = command === 'open' ? 'open' : 'run';
    const args = [];
    const userOptions = [...options];
    if (mode === 'run' && userOptions[0] === '--headed') args.push(userOptions.shift());
    if (mode === 'run' && userOptions[0] === '--spec' && specs.includes(userOptions[1])) {
        args.push(...userOptions.splice(0, 2));
    }
    if (userOptions.length) throw new Error('Use --spec followed by an approved Module 5 spec path.');

    const run = preparedRun();
    const unlock = lock(resolve(run.dir, 'runner.lock'));
    const evidence = resolve(output, 'evidence', `${new Date().toISOString().replaceAll(':', '-')}-${randomBytes(3).toString('hex')}`);
    mkdirSync(evidence, { recursive: true });
    const log = createWriteStream(resolve(evidence, 'runner.txt'));
    let detach = () => {};
    try {
        const database = await preflight(run);
        const php = execFileSync('php', ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });
        const cypress = execFileSync(process.execPath, ['node_modules/cypress/bin/cypress', 'version'], { encoding: 'utf8' });
        writeFileSync(resolve(evidence, 'preflight.json'), JSON.stringify({
            timestamp: new Date().toISOString(), runtime: run.id, database, baseUrl,
            platform: `${process.platform} ${process.arch}`, node: process.version, php, cypress: cypress.trim(),
            browser: 'chrome', mode, args,
        }, null, 2));
        console.log(`Bukti eksekusi: ${evidence}`);
        const child = spawn(process.execPath, [
            'node_modules/cypress/bin/cypress', mode, '--browser', 'chrome', ...args,
            ...(mode === 'open' ? ['--e2e'] : []),
        ], {
            cwd: root, stdio: ['inherit', 'pipe', 'pipe'],
            env: { ...run.env, ROOM_SENSE_E2E_EVIDENCE: evidence, NO_COLOR: '1' },
        });
        const forward = (stream) => (chunk) => {
            const safe = chunk.toString().replaceAll(run.metadata.fixturePassword, '[redacted]');
            stream.write(safe);
            log.write(stripVTControlCharacters(safe));
        };
        child.stdout.on('data', forward(process.stdout));
        child.stderr.on('data', forward(process.stderr));
        detach = onInterrupt(() => child.kill());
        process.exitCode = await finished(child);
    } catch (error) {
        log.write(error.message + '\n');
        throw error;
    } finally {
        detach();
        log.end();
        unlock();
    }
}

try {
    mkdirSync(output, { recursive: true });
    if (command === 'prepare' && !options.length) await prepare();
    else if (command === 'serve' && !options.length) await serve();
    else if (command === 'run' || command === 'open') await cypress();
    else throw new Error('Use prepare, serve, open or run.');
} catch (error) {
    console.error(error.message);
    if (error.stderr) console.error(String(error.stderr).trim());
    process.exitCode = 1;
}
