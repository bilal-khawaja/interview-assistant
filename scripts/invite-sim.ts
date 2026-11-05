/** Two accounts, one meeting: owner invites by link, a second account redeems it, a stranger cannot. */
import path from 'node:path';
import { BackendApi } from '../src/transcript/services/backend-api.client';
import { BackendProcess } from '../src/transcript/matrix/backend-process';
import { FakeDeepgram } from '../src/transcript/matrix/fake-deepgram';

const PW = 'invite-sim password 1';
const tag = Date.now().toString(36);
const ok = (n: string, c: boolean, d = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${n}${d ? ` (${d})` : ''}`);
const status = (p: Promise<unknown>) => p.then(() => 'allowed', (e: { status?: number }) => `status ${e.status}`);

const dg = new FakeDeepgram();
await dg.start();
const backend = new BackendProcess(path.resolve(import.meta.dir, '../backend/server'), {
  DEEPGRAM_API_KEY: 'x', DEEPGRAM_WS_URL: dg.url, OPENAI_API_KEY: 'sk-not-real',
});
await backend.start();
const url = backend.url;
try {
  const mk = async (who: string) => {
    const api = new BackendApi(url);
    api.setToken((await api.signUp({ name: who, email: `invsim-${tag}-${who}@example.com`, password: PW })).token);
    return api;
  };
  const [a, b, c] = [await mk('a'), await mk('b'), await mk('c')];
  const meeting = await a.startMeeting({ source: 'live', title: 'invite sim' });
  ok('B cannot open before invite', (await status(b.getMeeting(meeting.id))) === 'status 404');
  const inv = await a.createInvite(meeting.id, { expiresInMinutes: 10, maxUses: 1 });
  ok('link has token', inv.url.startsWith('interview-assistant://join/'), inv.url);
  const joined = await b.redeemInvite(inv.token);
  ok('B redeems link', joined.id === meeting.id);
  ok('B lists meeting', (await b.listMeetings()).some((m) => m.id === meeting.id));
  ok('B can open meeting', (await status(b.getMeeting(meeting.id))) === 'allowed');
  ok('C (maxUses=1) refused', (await status(c.redeemInvite(inv.token))) !== 'allowed', await status(c.redeemInvite(inv.token)));
  ok('C cannot open meeting', (await status(c.getMeeting(meeting.id))) === 'status 404');
  ok('B cannot create invites', (await status(b.createInvite(meeting.id, { expiresInMinutes: 5 }))) !== 'allowed');
  await a.endMeeting(meeting.id).catch(() => {});
} catch (e) {
  console.log('FAIL', e instanceof Error ? e.message : e, '\n', backend.logs.slice(-1500));
} finally {
  await backend.stop();
  await dg.stop();
}
