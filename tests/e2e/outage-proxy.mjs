// Stands between one test app and the local Supabase, so a test can take
// Supabase away from that app and give it back (see outage.spec.ts):
//
//   POST /__outage   with the body `ok`, `down`, `503` or `429`
//
// `down` drops the connection without an answer, as a network failure does.
// `503` and `429` answer every request so, as a gateway that has no healthy
// server behind it and a rate limit do. Nothing reaches Supabase meanwhile.
import { createServer, request } from 'node:http';

const target = new URL(process.env.TARGET ?? '');
const port = Number(process.env.PORT);
const MODES = ['ok', 'down', '503', '429'];
let mode = 'ok';

const ANSWERS = {
	503: { 'content-type': 'text/plain', body: 'no healthy upstream' },
	429: {
		'content-type': 'application/json',
		body: JSON.stringify({ code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' })
	}
};

createServer((incoming, outgoing) => {
	if (incoming.url === '/__outage') {
		let body = '';
		incoming.on('data', (chunk) => (body += chunk));
		incoming.on('end', () => {
			if (incoming.method === 'POST' && MODES.includes(body)) mode = body;
			outgoing.writeHead(incoming.method !== 'POST' || mode === body ? 200 : 400).end(mode);
		});
		return;
	}
	if (mode === 'down') {
		incoming.socket.destroy();
		return;
	}
	if (mode !== 'ok') {
		const { body, ...headers } = ANSWERS[mode];
		incoming.resume();
		outgoing.writeHead(Number(mode), headers).end(body);
		return;
	}
	const passed = request(
		{
			host: target.hostname,
			port: target.port,
			method: incoming.method,
			path: incoming.url,
			headers: { ...incoming.headers, host: target.host }
		},
		(answer) => {
			outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
			answer.pipe(outgoing);
		}
	);
	passed.on('error', () => outgoing.destroy());
	incoming.pipe(passed);
}).listen(port, '127.0.0.1');
