import { defineConfig } from 'cypress';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { baseUrl, fixture, mailbox, output, preflight, runtime, specs } from './cypress/runtime/runtime.js';

export default defineConfig({
    viewportWidth: 1366,
    viewportHeight: 860,
    screenshotsFolder: '.room-sense-e2e/screenshots',
    screenshotOnRunFailure: true,
    video: false,
    retries: 0,
    blockHosts: ['*.pusher.com', '*.pusherapp.com'],
    e2e: {
        baseUrl,
        specPattern: specs,
        testIsolation: true,
        setupNodeEvents(on, config) {
            const run = runtime(process.env.ROOM_SENSE_E2E_RUN);
            const evidence = process.env.ROOM_SENSE_E2E_EVIDENCE;
            if (config.baseUrl !== baseUrl || !evidence || !existsSync(resolve(run.dir, 'runner.lock'))
                || !resolve(evidence).startsWith(resolve(output, 'evidence') + (process.platform === 'win32' ? '\\' : '/'))) {
                throw new Error('Use the Room Sense npm interface with the verified loopback target.');
            }
            config.screenshotsFolder = resolve(evidence, 'screenshots');
            config.env = { fixturePassword: run.metadata.fixturePassword };
            on('before:browser:launch', (browser, launchOptions) => {
                if (browser.family === 'chromium') {
                    launchOptions.args.push('--host-resolver-rules=MAP *.pusher.com ~NOTFOUND, MAP *.pusherapp.com ~NOTFOUND');
                }
                return launchOptions;
            });
            on('task', {
                async seed(profile) {
                    await preflight(run);
                    writeFileSync(run.mail, '');
                    return fixture(run, 'seed', profile);
                },
                inspect: () => fixture(run, 'inspect'),
                mailbox: () => mailbox(run),
                async received({ recipient, kind }) {
                    const deadline = Date.now() + 4500;
                    do {
                        const messages = mailbox(run).filter((mail) => mail.kind === kind && mail.recipients.includes(recipient));
                        if (messages.length) return messages;
                        await delay(150);
                    } while (Date.now() < deadline);
                    return [];
                },
            });
            on('after:run', (result) => {
                if (!result?.runs) return;
                const summary = {
                    started: result.startedTestsAt, ended: result.endedTestsAt,
                    durationMs: result.totalDuration, browser: result.browserName,
                    browserVersion: result.browserVersion, cypress: result.cypressVersion,
                    total: result.totalTests, passed: result.totalPassed, failed: result.totalFailed,
                    pending: result.totalPending, skipped: result.totalSkipped,
                    specs: result.runs.map((spec) => ({
                        path: spec.spec.relative,
                        tests: spec.tests.map((test) => ({
                            title: test.title.at(-1),
                            status: test.state,
                            durationMs: test.duration ?? null,
                            error: test.displayError?.replaceAll(run.metadata.fixturePassword, '[redacted]') ?? null,
                        })),
                    })),
                };
                writeFileSync(resolve(evidence, 'results.json'), JSON.stringify(summary, null, 2));
                writeFileSync(resolve(evidence, 'mail-capture.json'), JSON.stringify(mailbox(run), null, 2));
            });
            return config;
        },
    },
});
