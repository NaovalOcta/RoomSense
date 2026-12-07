import { appendFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';

// A loopback-only SMTP sink. Keep just envelope and link classification, never MIME bodies or tokens.
export function mailSink(file) {
    return createServer((socket) => {
        const input = createInterface({ input: socket, crlfDelay: Infinity });
        const reply = (line) => socket.write(line + '\r\n');
        let sender = false;
        let recipients = [];
        let data = null;
        const reset = () => { sender = false; recipients = []; data = null; };
        socket.setTimeout(6000, () => socket.destroy());
        socket.on('error', () => socket.destroy());
        input.on('error', () => socket.destroy());
        reply('220 roomsense.test E2E capture only');

        input.on('line', (line) => {
            if (data !== null) {
                if (line !== '.') {
                    data += line + '\n';
                    if (data.length > 256000) {
                        socket.end('552 Message too large\r\n');
                        input.close();
                    }
                    return;
                }
                const decoded = data.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex) =>
                    String.fromCharCode(Number.parseInt(hex, 16)));
                const kind = /http:\/\/127\.0\.0\.1:18085\/reset-password\/[a-z0-9]+/i.test(decoded)
                    ? 'password-reset'
                    : /http:\/\/127\.0\.0\.1:18085\/email\/verify\//i.test(decoded)
                        ? 'email-verification' : 'other';
                appendFileSync(file, JSON.stringify({ recipients, kind, acceptedAt: new Date().toISOString() }) + '\n');
                reset();
                reply('250 Captured locally');
            } else if (/^(EHLO|HELO) /i.test(line)) {
                reply('250 roomsense.test');
            } else if (/^MAIL FROM:<sender@roomsense\.test>$/i.test(line)) {
                reset();
                sender = true;
                reply('250 OK');
            } else if (sender && /^RCPT TO:<(?:borrower@roomsense\.test|roomsense\.e2e\.[a-f0-9]{24}@webmail\.umm\.ac\.id)>$/i.test(line)) {
                recipients.push(line.slice(9, -1).toLowerCase());
                reply('250 OK');
            } else if (/^DATA$/i.test(line) && recipients.length) {
                data = '';
                reply('354 End with a dot');
            } else if (/^RSET$/i.test(line)) {
                reset();
                reply('250 OK');
            } else if (/^NOOP$/i.test(line)) {
                reply('250 OK');
            } else if (/^QUIT$/i.test(line)) {
                socket.end('221 Bye\r\n');
            } else {
                reply('550 Unsupported command or non-fixture envelope');
            }
        });
    });
}
