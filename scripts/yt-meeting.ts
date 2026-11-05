/**
 * Starts a live meeting on a running backend and "speaks" cached YouTube audio into it as a microphone,
 * so the Electron app (signed in as the same account) shows interim and final text.
 *
 *   bun run scripts/yt-meeting.ts --email you@example.com --password '...' [--backend URL] [--loops 1]
 *
 * Needs the PCM cache made by `backend/server`: bun run scripts/mic-replay.ts (spool/mic-replay/*.pcm).
 * Signs in, or creates the account when it does not exist. Ctrl+C ends the meeting.
 */
import { Glob } from 'bun';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BackendApi } from '../src/transcript/services/backend-api.client';
import { MeetingService } from '../src/transcript/services/meeting.service';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    email: { type: 'string' },
    password: { type: 'string' },
    backend: { type: 'string', default: 'http://localhost:3000' },
    loops: { type: 'string', default: '1' },
  },
});
if (!values.email || !values.password) {
  console.error('usage: bun run scripts/yt-meeting.ts --email E --password P [--backend URL] [--loops N]');
  process.exit(2);
}

const dir = path.resolve(import.meta.dir, '../backend/server/spool/mic-replay');
// The most recently cached video wins, so replaying a new link just needs mic-replay run on it first.
const file = [...new Glob('*.pcm').scanSync(dir)]
  .map((name) => ({ name, mtime: Bun.file(path.join(dir, name)).lastModified }))
  .sort((a, b) => b.mtime - a.mtime)[0]?.name;
if (!file) {
  console.error(`no .pcm in ${dir}; run "bun run scripts/mic-replay.ts" in backend/server first`);
  process.exit(1);
}
const pcm = new Uint8Array(await Bun.file(path.join(dir, file)).arrayBuffer());
const url = values.backend!.replace(/\/+$/, '');

const api = new BackendApi(url);
let token: string;
try {
  token = (await api.signIn({ email: values.email, password: values.password })).token;
} catch {
  token = (await api.signUp({ name: 'YT Replay', email: values.email, password: values.password })).token;
  console.log('created account', values.email);
}
api.setToken(token);

const meetings = new MeetingService(api, {});
meetings.onEvent((event) => {
  if (event.type === 'segment') console.log(`FINAL #${event.event.segment.seq} ${event.event.segment.text}`);
});
const meeting = await meetings.start({ source: 'live', title: `YT replay ${new Date().toLocaleTimeString()}` });
console.log(`meeting ${meeting.id} started; open it in the app (Meetings)`);

let stop = false;
process.on('SIGINT', () => (stop = true));
const CHUNK = 3200; // 100 ms of 16 kHz mono 16-bit
for (let loop = 0; loop < Number(values.loops) && !stop; loop++) {
  for (let at = 0; at < pcm.length && !stop; at += CHUNK) {
    meetings.sendAudio(pcm.subarray(at, Math.min(at + CHUNK, pcm.length)));
    await Bun.sleep(100);
  }
}
await Bun.sleep(5_000);
await meetings.end(meeting.id);
console.log('meeting ended');
meetings.dispose();
process.exit(0);
