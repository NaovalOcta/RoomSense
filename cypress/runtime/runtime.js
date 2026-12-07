import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../..', import.meta.url));
export const output = resolve(root, '.room-sense-e2e');
export const baseUrl = 'http://127.0.0.1:18085';
export const smtpPort = 18026;
export const specs = [
    'login', 'register', 'forgot-password', 'booking-room', 'booking-history',
    'searching-filtering', 'notification-management', 'profile-management',
].map((name) => `cypress/e2e/${name}.cy.js`);

export function runtime(id) {
    if (!/^[a-f0-9]{24}$/.test(id ?? '')) {
        throw new Error('Prepare the Room Sense E2E environment first.');
    }
    const dir = resolve(output, id);
    return {
        id, dir,
        env: { ...process.env, ROOM_SENSE_E2E_RUN: id },
        mail: resolve(dir, 'mail.jsonl'),
        metadata: JSON.parse(readFileSync(resolve(dir, 'state.json'), 'utf8')),
    };
}

export const phpOptions = process.platform === 'win32' ? ['-d', 'extension=pdo_sqlite'] : [];

export function fixture(run, ...args) {
    return JSON.parse(execFileSync('php', [
        ...phpOptions, 'cypress/runtime/fixture.php', ...args,
    ], { cwd: root, env: run.env, encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'] }));
}

export function mailbox(run) {
    return readFileSync(run.mail, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export async function preflight(run) {
    const response = await fetch(`${baseUrl}/up`, {
        signal: AbortSignal.timeout(3500), redirect: 'error',
    });
    if (!response.ok || response.headers.get('X-RoomSense-E2E') !== run.id) {
        throw new Error('The loopback application did not identify itself as the prepared Room Sense E2E run.');
    }
    const page = await fetch(`${baseUrl}/login`, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    const html = await page.text();
    const assets = [...new Set(html.match(/\/build-e2e\/assets\/[^"\s<>]+/g))];
    if (!page.ok || !html.includes('RoomSense') || assets.length < 2) {
        throw new Error('The Room Sense login page or dedicated Vite assets are missing.');
    }
    for (const asset of assets) {
        const result = await fetch(baseUrl + asset, { signal: AbortSignal.timeout(3500), redirect: 'error' });
        if (!result.ok) throw new Error('A dedicated Vite asset is unavailable.');
        await result.body.cancel();
    }
    await new Promise((resolve, reject) => {
        const socket = connect(smtpPort, '127.0.0.1');
        socket.setTimeout(2500, () => socket.destroy(new Error('SMTP capture is not responding.')));
        socket.once('error', reject);
        socket.once('data', (line) => {
            socket.end('QUIT\r\n');
            if (line.toString().startsWith('220 roomsense.test E2E capture only')) resolve();
            else reject(new Error('The SMTP listener does not identify itself as Room Sense E2E.'));
        });
    });
    mailbox(run);
    return fixture(run, 'check');
}
