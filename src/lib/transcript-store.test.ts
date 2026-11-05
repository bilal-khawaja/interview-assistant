import { beforeEach, describe, expect, test } from 'bun:test';
import type {
  ApiResult,
  Meeting,
  MeetingChangedEvent,
  StartMeetingInput,
  TranscriptInterimEvent,
  TranscriptResetEvent,
  TranscriptSegment,
  TranscriptSegmentEvent,
  TranscriptStatusEvent,
} from '../types/transcript';
import {
  BACKEND_URL_KEY,
  MIC_DEVICE_KEY,
  TranscriptStore,
  type MicStarter,
  type TranscriptApi,
} from './transcript-store';

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'm1',
  title: 'test',
  role: 'owner',
  status: 'live',
  source: 'live',
  startedAt: null,
  endedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});

const segment = (seq: number, text = `s${seq}`): TranscriptSegment => ({
  seq,
  text,
  startMs: seq * 1000,
  endMs: seq * 1000 + 900,
  source: 'deepgram',
  speakerKey: 'spk_0',
  speaker: null,
  createdAt: '2026-01-01T00:00:00Z',
});

class FakeApi implements TranscriptApi {
  handlers!: Parameters<TranscriptApi['listen']>[0];
  meetings: Meeting[] = [];
  healthy = true;
  startResult: ApiResult<{ meeting: Meeting }> = { meeting: meeting() };
  endResult: ApiResult<{ meeting: Meeting }> = { meeting: meeting({ status: 'ended' }) };
  subscribeResult: ApiResult<{ meeting: Meeting }> = { meeting: meeting() };
  activeResult: { meeting: Meeting | null; owned: boolean; speaking: boolean } = {
    meeting: null,
    owned: false,
    speaking: false,
  };
  joinResult: ApiResult<{ meeting: Meeting }> = { meeting: meeting({ role: 'participant' }) };
  leaveResult: ApiResult<{ ok: true }> = { ok: true };
  joinCalls: { token: string; speak: boolean }[] = [];
  calls: string[] = [];
  audio: Uint8Array[] = [];
  startInputs: StartMeetingInput[] = [];
  configuredWith: string[] = [];
  startGate: Promise<void> | null = null;

  async configure(url: string): Promise<ApiResult<{ url: string }>> {
    this.configuredWith.push(url);
    if (!/^https?:\/\//.test(url)) return { error: 'backend URL must start with http:// or https://' };
    return { url: url.replace(/\/+$/, '') };
  }
  async health(): Promise<ApiResult<{ ok: true }>> {
    return this.healthy ? { ok: true } : { error: 'cannot reach the backend' };
  }
  async list(): Promise<ApiResult<{ meetings: Meeting[] }>> {
    return this.healthy ? { meetings: this.meetings } : { error: 'cannot reach the backend' };
  }
  async active() {
    return this.activeResult;
  }
  async start(input: StartMeetingInput) {
    this.calls.push('start');
    this.startInputs.push(input);
    await this.startGate;
    return this.startResult;
  }
  async join(token: string, speak: boolean) {
    this.calls.push('join');
    this.joinCalls.push({ token, speak });
    return this.joinResult;
  }
  async leave(id: string) {
    this.calls.push(`leave:${id}`);
    return this.leaveResult;
  }
  async end(id: string) {
    this.calls.push(`end:${id}`);
    return this.endResult;
  }
  async subscribe(id: string) {
    this.calls.push(`subscribe:${id}`);
    return this.subscribeResult;
  }
  async unsubscribe() {
    this.calls.push('unsubscribe');
  }
  async sendAudio(data: Uint8Array) {
    this.audio.push(data);
  }
  listen(handlers: Parameters<TranscriptApi['listen']>[0]) {
    this.handlers = handlers;
    return () => undefined;
  }
  // helpers to play the main process
  segment(e: TranscriptSegmentEvent) {
    this.handlers.onSegment(e);
  }
  status(e: TranscriptStatusEvent) {
    this.handlers.onStatus(e);
  }
  reset(e: TranscriptResetEvent) {
    this.handlers.onReset(e);
  }
  interim(e: TranscriptInterimEvent) {
    this.handlers.onInterim?.(e);
  }
  changed(e: MeetingChangedEvent) {
    this.handlers.onMeeting(e);
  }
}

class FakeMic implements MicStarter {
  starts: { deviceId?: string }[] = [];
  stops = 0;
  fail: unknown = null;
  options!: Parameters<MicStarter['start']>[0];
  async start(options: Parameters<MicStarter['start']>[0]) {
    if (this.fail) throw this.fail;
    this.starts.push({ deviceId: options.deviceId });
    this.options = options;
    return { stop: () => void this.stops++ };
  }
  describeError(error: unknown) {
    return `mic: ${String(error)}`;
  }
}

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

let api: FakeApi;
let mic: FakeMic;
let storage: MemoryStorage;
let store: TranscriptStore;

beforeEach(async () => {
  api = new FakeApi();
  mic = new FakeMic();
  storage = new MemoryStorage();
  store = new TranscriptStore(api, mic, storage);
  await store.init();
});

const chunk = (n: number) => new Uint8Array(3200).fill(n);

describe('TranscriptStore', () => {
  test('init configures the saved backend URL, checks health and loads meetings', async () => {
    storage.setItem(BACKEND_URL_KEY, 'http://example:4000');
    api = new FakeApi();
    api.meetings = [meeting({ id: 'old', status: 'ended' })];
    store = new TranscriptStore(api, mic, storage);
    await store.init();
    expect(api.configuredWith).toEqual(['http://example:4000']);
    expect(store.getState().backend).toBe('ok');
    expect(store.getState().meetings.map((m) => m.id)).toEqual(['old']);
  });

  test('an unreachable backend is reported, not thrown', async () => {
    api = new FakeApi();
    api.healthy = false;
    store = new TranscriptStore(api, mic, storage);
    await store.init();
    expect(store.getState().backend).toBe('down');
    expect(store.getState().backendError).toContain('cannot reach');
    expect(store.getState().listError).toContain('cannot reach');
  });

  test('starting a live meeting opens the mic first, remembers the device, and streams audio after', async () => {
    const started = await store.startMeeting({ source: 'live' }, 'headset-1');
    expect(started).toBe(true);
    expect(mic.starts).toEqual([{ deviceId: 'headset-1' }]);
    expect(storage.getItem(MIC_DEVICE_KEY)).toBe('headset-1');
    expect(store.getState()).toMatchObject({ runningHere: true, micActive: true, starting: false });

    mic.options.onChunk(chunk(1));
    await Promise.resolve();
    expect(api.audio.map((c) => c[0])).toEqual([1]);
  });

  test('audio captured while the start request is in flight is not lost and arrives in order', async () => {
    let release!: () => void;
    api.startGate = new Promise((resolve) => (release = resolve));
    const pending = store.startMeeting({ source: 'live' });
    await Promise.resolve();
    await Promise.resolve();
    mic.options.onChunk(chunk(1));
    mic.options.onChunk(chunk(2));
    expect(api.audio).toHaveLength(0);
    release();
    await pending;
    mic.options.onChunk(chunk(3));
    await Promise.resolve();
    expect(api.audio.map((c) => c[0])).toEqual([1, 2, 3]);
  });

  test('a microphone that cannot open stops the start before any meeting is created', async () => {
    mic.fail = 'denied';
    const started = await store.startMeeting({ source: 'live' });
    expect(started).toBe(false);
    expect(api.calls).not.toContain('start');
    expect(store.getState().error).toBe('mic: denied');
    expect(store.getState()).toMatchObject({ starting: false, runningHere: false, micActive: false });
  });

  test('a backend that refuses the start releases the microphone and explains a 409', async () => {
    api.startResult = { error: 'a meeting is already live', status: 409, meetingId: 'other' };
    const started = await store.startMeeting({ source: 'live' });
    expect(started).toBe(false);
    expect(mic.stops).toBe(1);
    expect(store.getState().error).toContain('already running');
    expect(store.getState().micActive).toBe(false);
  });

  test('a youtube meeting never touches the microphone', async () => {
    api.startResult = { meeting: meeting({ source: 'youtube' }) };
    await store.startMeeting({ source: 'youtube', url: 'https://youtu.be/x' });
    expect(mic.starts).toHaveLength(0);
    expect(store.getState().runningHere).toBe(true);
    expect(api.startInputs[0]).toEqual({ source: 'youtube', url: 'https://youtu.be/x' });
  });

  test('a second start while one runs here is ignored', async () => {
    await store.startMeeting({ source: 'live' });
    expect(await store.startMeeting({ source: 'live' })).toBe(false);
    expect(api.startInputs).toHaveLength(1);
  });

  test('segments append in order, ignore repeats, and reset clears them', async () => {
    await store.startMeeting({ source: 'live' });
    api.changed({ meeting: meeting() });
    api.segment({ meetingId: 'm1', segment: segment(1) });
    api.segment({ meetingId: 'm1', segment: segment(2) });
    api.segment({ meetingId: 'm1', segment: segment(2, 'dup') });
    api.segment({ meetingId: 'other', segment: segment(3) });
    expect(store.getState().segments.map((s) => s.text)).toEqual(['s1', 's2']);
    api.reset({ meetingId: 'm1' });
    expect(store.getState().segments).toEqual([]);
  });

  test('partial text shows per speaker, is replaced by the next, and gives way to its stored segment', async () => {
    await store.startMeeting({ source: 'live' });
    api.changed({ meeting: meeting() });
    const partial = (speakerKey: string | null, text: string, startMs: number) => ({
      meetingId: 'm1',
      interim: { speakerKey, speaker: null, text, startMs, endMs: startMs + 500 },
    });
    api.interim(partial('spk_0', 'hel', 1000));
    api.interim(partial('spk_0', 'hello wor', 1000));
    api.interim(partial('spk_1', 'hi', 1200));
    expect(store.getState().interims.map((i) => i.text)).toEqual(['hello wor', 'hi']);

    // spk_0's segment covers its partial; spk_1's stays.
    api.segment({ meetingId: 'm1', segment: segment(1) });
    expect(store.getState().interims.map((i) => i.text)).toEqual(['hi']);
  });

  test('partial text that starts after the stored segment is kept, and a late partial for stored words is ignored', async () => {
    await store.startMeeting({ source: 'live' });
    api.changed({ meeting: meeting() });
    const partial = (text: string, startMs: number) => ({
      meetingId: 'm1',
      interim: { speakerKey: 'spk_0', speaker: null, text, startMs, endMs: startMs + 500 },
    });
    api.interim(partial('next sentence', 1900));
    api.segment({ meetingId: 'm1', segment: segment(1) }); // covers 1000..1900
    expect(store.getState().interims.map((i) => i.text)).toEqual(['next sentence']);

    api.interim(partial('stale', 1000));
    expect(store.getState().interims.map((i) => i.text)).toEqual(['next sentence']);
  });

  test('partial text for another meeting, or empty, is ignored, and a reset clears it', async () => {
    await store.startMeeting({ source: 'live' });
    api.changed({ meeting: meeting() });
    const make = (meetingId: string, text: string) => ({
      meetingId,
      interim: { speakerKey: 'spk_0', speaker: null, text, startMs: 5000, endMs: 5500 },
    });
    api.interim(make('other', 'nope'));
    api.interim(make('m1', '  '));
    expect(store.getState().interims).toEqual([]);
    api.interim(make('m1', 'yes'));
    expect(store.getState().interims).toHaveLength(1);
    api.reset({ meetingId: 'm1' });
    expect(store.getState().interims).toEqual([]);
  });

  test('stream status and its detail are tracked for the open meeting only', async () => {
    await store.startMeeting({ source: 'live' });
    api.status({ meetingId: 'm1', status: 'degraded', detail: 'database unreachable' });
    expect(store.getState()).toMatchObject({ status: 'degraded', detail: 'database unreachable' });
    api.status({ meetingId: 'zzz', status: 'live' });
    expect(store.getState().status).toBe('degraded');
  });

  test('ending stops the mic, calls the backend, and frees the window for other meetings', async () => {
    await store.startMeeting({ source: 'live' });
    await store.endMeeting();
    expect(api.calls).toContain('end:m1');
    expect(mic.stops).toBe(1);
    expect(store.getState()).toMatchObject({ runningHere: false, micActive: false, ending: false });
    expect(store.getState().meeting?.status).toBe('ended');
  });

  test('a failed end keeps the meeting running here and shows the error', async () => {
    await store.startMeeting({ source: 'live' });
    api.endResult = { error: 'cannot reach the backend' };
    await store.endMeeting();
    expect(store.getState().error).toContain('cannot reach');
    expect(store.getState().runningHere).toBe(true);
  });

  test('the server ending the meeting stops the microphone and frees the window', async () => {
    await store.startMeeting({ source: 'live' });
    api.changed({ meeting: meeting({ status: 'ended' }) });
    expect(store.getState()).toMatchObject({ runningHere: false, micActive: false });
    expect(mic.stops).toBe(1);
  });

  test('ended status after the tail is delivered also frees the window', async () => {
    await store.startMeeting({ source: 'live' });
    api.status({ meetingId: 'm1', status: 'ended' });
    expect(store.getState().runningHere).toBe(false);
  });

  test('losing the microphone mid-meeting surfaces an error but keeps the meeting', async () => {
    await store.startMeeting({ source: 'live' });
    mic.options.onEnded('The microphone was disconnected.');
    expect(store.getState().error).toContain('disconnected');
    expect(store.getState()).toMatchObject({ micActive: false, runningHere: true });
  });

  test('a "cannot reach" notice clears itself once the stream is live again, other errors stay', async () => {
    await store.startMeeting({ source: 'live' });
    api.endResult = { error: 'cannot reach the backend at http://localhost:3000' };
    await store.endMeeting();
    expect(store.getState().error).toContain('cannot reach');
    api.status({ meetingId: 'm1', status: 'live' });
    expect(store.getState().error).toBeNull();
    expect(store.getState().backend).toBe('ok');

    mic.options.onEnded('The microphone was disconnected.');
    api.status({ meetingId: 'm1', status: 'live' });
    expect(store.getState().error).toContain('disconnected');
  });

  test('a successful meeting-list refresh also clears a stale connection error', async () => {
    await store.startMeeting({ source: 'live' });
    api.endResult = { error: 'the backend at http://x did not answer in time' };
    await store.endMeeting();
    expect(store.getState().error).not.toBeNull();
    await store.refreshMeetings();
    expect(store.getState().error).toBeNull();
  });

  test('mic level updates reach the state', async () => {
    await store.startMeeting({ source: 'live' });
    mic.options.onLevel(0.4);
    expect(store.getState().micLevel).toBe(0.4);
  });

  test('opening a stored meeting subscribes and clears the previous transcript', async () => {
    api.subscribeResult = { meeting: meeting({ id: 'old', status: 'ended', source: null }) };
    api.changed({ meeting: meeting({ id: 'x' }) });
    api.segment({ meetingId: 'x', segment: segment(1) });
    await store.openMeeting('old');
    expect(api.calls).toContain('subscribe:old');
    expect(store.getState().meeting?.id).toBe('old');
    expect(store.getState().segments).toEqual([]);
  });

  test('opening another meeting is refused while one runs here', async () => {
    await store.startMeeting({ source: 'live' });
    await store.openMeeting('old');
    expect(api.calls).not.toContain('subscribe:old');
    await store.closeMeeting();
    expect(api.calls).not.toContain('unsubscribe');
    expect(store.getState().meeting?.id).toBe('m1');
  });

  test('closing a stored meeting unsubscribes and clears the view', async () => {
    await store.openMeeting('m1');
    await store.closeMeeting();
    expect(api.calls).toContain('unsubscribe');
    expect(store.getState().meeting).toBeNull();
  });

  test('a reloaded window resumes the meeting this app owns, including the microphone', async () => {
    storage.setItem(MIC_DEVICE_KEY, 'headset-1');
    api = new FakeApi();
    api.activeResult = { meeting: meeting(), owned: true, speaking: false };
    mic = new FakeMic();
    store = new TranscriptStore(api, mic, storage);
    await store.init();
    expect(api.calls).toContain('subscribe:m1');
    expect(mic.starts).toEqual([{ deviceId: 'headset-1' }]);
    expect(store.getState()).toMatchObject({ runningHere: true, micActive: true });
    mic.options.onChunk(chunk(9));
    await Promise.resolve();
    expect(api.audio).toHaveLength(1);
  });

  test('a reloaded window only watches a meeting it does not own', async () => {
    api = new FakeApi();
    api.activeResult = { meeting: meeting({ role: 'participant' }), owned: false, speaking: false };
    mic = new FakeMic();
    store = new TranscriptStore(api, mic, storage);
    await store.init();
    expect(mic.starts).toHaveLength(0);
    expect(store.getState().runningHere).toBe(false);
    expect(store.getState().meeting?.id).toBe('m1');
  });

  test('setBackendUrl saves a valid URL and rejects a bad one without changing anything', async () => {
    expect(await store.setBackendUrl('http://localhost:4000/')).toBeNull();
    expect(storage.getItem(BACKEND_URL_KEY)).toBe('http://localhost:4000');
    expect(store.getState().backendUrl).toBe('http://localhost:4000');

    expect(await store.setBackendUrl('nope')).toContain('http');
    expect(store.getState().backendUrl).toBe('http://localhost:4000');
  });

  test('subscribers are notified and can unsubscribe', async () => {
    let calls = 0;
    const off = store.subscribe(() => calls++);
    api.changed({ meeting: meeting() });
    expect(calls).toBeGreaterThan(0);
    const seen = calls;
    off();
    api.changed({ meeting: meeting({ id: 'z' }) });
    expect(calls).toBe(seen);
  });
});

const TOKEN = 'k3J9_aZx-0pQwErTyUiOpAsDfGhJkLzXcVbNm12345A';
const LINK = `interview-assistant://join/${TOKEN}`;

describe('TranscriptStore joining a meeting', () => {
  test('joining opens the microphone first, then redeems the link and speaks into the meeting', async () => {
    const joined = await store.joinMeeting(LINK, { speak: true, micDeviceId: 'headset-2' });
    expect(joined).toBe(true);
    expect(mic.starts).toEqual([{ deviceId: 'headset-2' }]);
    expect(storage.getItem(MIC_DEVICE_KEY)).toBe('headset-2');
    expect(api.joinCalls).toEqual([{ token: TOKEN, speak: true }]);
    expect(store.getState()).toMatchObject({
      speakingHere: true,
      runningHere: false,
      micActive: true,
      joining: false,
      meeting: { id: 'm1', role: 'participant' },
    });
    mic.options.onChunk(chunk(4));
    await Promise.resolve();
    expect(api.audio.map((c) => c[0])).toEqual([4]);
  });

  test('audio captured while the join is in flight is sent once it succeeds', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const original = api.join.bind(api);
    api.join = async (token, speak) => {
      await gate;
      return original(token, speak);
    };
    const joining = store.joinMeeting(LINK, { speak: true });
    await Promise.resolve();
    await Promise.resolve();
    mic.options.onChunk(chunk(1));
    mic.options.onChunk(chunk(2));
    expect(api.audio).toHaveLength(0);
    release();
    await joining;
    expect(api.audio.map((c) => c[0])).toEqual([1, 2]);
  });

  test('a microphone that dies while the join is in flight joins as a listener, not as a speaker', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const original = api.join.bind(api);
    api.join = async (token, speak) => {
      await gate;
      return original(token, speak);
    };
    const joining = store.joinMeeting(LINK, { speak: true });
    await Promise.resolve();
    await Promise.resolve();
    mic.options.onEnded('The microphone was disconnected.');
    release();
    expect(await joining).toBe(true);
    expect(store.getState()).toMatchObject({ speakingHere: false, micActive: false, meeting: { role: 'participant' } });
    expect(store.getState().error).toContain('disconnected');
  });

  test('joining without the microphone only listens', async () => {
    expect(await store.joinMeeting(LINK, { speak: false })).toBe(true);
    expect(mic.starts).toHaveLength(0);
    expect(api.joinCalls).toEqual([{ token: TOKEN, speak: false }]);
    expect(store.getState()).toMatchObject({ speakingHere: false, micActive: false, meeting: { role: 'participant' } });
  });

  test('a microphone that cannot open stops the join before the link is spent', async () => {
    mic.fail = new Error('denied');
    expect(await store.joinMeeting(LINK, { speak: true })).toBe(false);
    expect(api.joinCalls).toHaveLength(0);
    expect(store.getState().error).toContain('denied');
    expect(store.getState().joining).toBe(false);
  });

  test('joining while a meeting runs here is refused with a reason', async () => {
    await store.startMeeting({ source: 'live' });
    expect(await store.joinMeeting(LINK, { speak: false })).toBe(false);
    expect(api.joinCalls).toHaveLength(0);
    expect(store.getState().error).toContain('Leave or end your current meeting');
  });

  test('a text that is not a meeting link is refused without calling the backend', async () => {
    expect(await store.joinMeeting('hello', { speak: false })).toBe(false);
    expect(api.joinCalls).toHaveLength(0);
    expect(store.getState().error).toContain('meeting link');
  });

  test('a link the backend does not accept releases the microphone and says so plainly', async () => {
    api.joinResult = { error: 'not found', status: 404 };
    expect(await store.joinMeeting(LINK, { speak: true })).toBe(false);
    expect(mic.stops).toBe(1);
    expect(store.getState()).toMatchObject({ micActive: false, speakingHere: false, joining: false, meeting: null });
    expect(store.getState().error).toContain('invalid, has expired');
  });

  test('a link to your own meeting joins nothing and says so', async () => {
    api.joinResult = { meeting: meeting({ role: 'owner' }) };
    expect(await store.joinMeeting(LINK, { speak: true })).toBe(false);
    expect(store.getState()).toMatchObject({ meeting: null, speakingHere: false, micActive: false, joining: false });
    expect(store.getState().error).toContain('your own meeting');
    expect(mic.stops).toBe(1);
    expect(api.calls).toContain('unsubscribe');
  });

  test('a main process that cannot answer the join leaves the window usable and tells the person to restart', async () => {
    api.join = async () => {
      throw new Error('No handler registered for transcript.meetingJoin');
    };
    expect(await store.joinMeeting(LINK, { speak: true })).toBe(false);
    expect(store.getState().joining).toBe(false);
    expect(store.getState().micActive).toBe(false);
    expect(store.getState().error).toContain('start it again');
  });

  test('a meeting that is not live takes no microphone even if one was asked for', async () => {
    api.joinResult = { meeting: meeting({ role: 'participant', status: 'ended', source: null }) };
    expect(await store.joinMeeting(LINK, { speak: true })).toBe(true);
    expect(store.getState()).toMatchObject({ speakingHere: false, micActive: false });
    expect(mic.stops).toBe(1);
  });

  test('while speaking in a meeting, other meetings cannot be started, opened or closed', async () => {
    await store.joinMeeting(LINK, { speak: true });
    expect(await store.startMeeting({ source: 'live' })).toBe(false);
    await store.openMeeting('other');
    await store.closeMeeting();
    expect(api.calls).not.toContain('start');
    expect(api.calls).not.toContain('subscribe:other');
    expect(api.calls).not.toContain('unsubscribe');
    expect(store.getState().meeting?.id).toBe('m1');
  });

  test('leaving stops the microphone, tells the backend and frees the window', async () => {
    await store.joinMeeting(LINK, { speak: true });
    await store.leaveMeeting();
    expect(api.calls).toContain('leave:m1');
    expect(api.calls).toContain('unsubscribe');
    expect(mic.stops).toBe(1);
    expect(store.getState()).toMatchObject({ speakingHere: false, micActive: false, meeting: null, ending: false });
  });

  test('a failed leave keeps the meeting and shows the error', async () => {
    await store.joinMeeting(LINK, { speak: true });
    api.leaveResult = { error: 'cannot reach the backend' };
    await store.leaveMeeting();
    expect(store.getState().meeting?.id).toBe('m1');
    expect(store.getState().error).toContain('cannot reach');
    expect(store.getState().ending).toBe(false);
  });

  test('the owner cannot "leave" their own meeting', async () => {
    await store.startMeeting({ source: 'live' });
    await store.leaveMeeting();
    expect(api.calls.some((c) => c.startsWith('leave:'))).toBe(false);
    expect(store.getState().runningHere).toBe(true);
  });

  test('being removed stops the microphone, closes the meeting and explains', async () => {
    await store.joinMeeting(LINK, { speak: true });
    api.status({ meetingId: 'm1', status: 'removed' });
    expect(store.getState()).toMatchObject({ meeting: null, speakingHere: false, micActive: false });
    expect(store.getState().error).toBe('You were removed from this meeting.');
    expect(mic.stops).toBe(1);
  });

  test('the meeting ending frees a speaking participant', async () => {
    await store.joinMeeting(LINK, { speak: true });
    api.changed({ meeting: meeting({ role: 'participant', status: 'ended' }) });
    expect(store.getState()).toMatchObject({ speakingHere: false, micActive: false });
  });

  test('a reloaded window picks the microphone back up for a meeting it speaks in', async () => {
    storage.setItem(MIC_DEVICE_KEY, 'headset-1');
    api = new FakeApi();
    api.activeResult = { meeting: meeting({ role: 'participant' }), owned: false, speaking: true };
    mic = new FakeMic();
    store = new TranscriptStore(api, mic, storage);
    await store.init();
    expect(mic.starts).toEqual([{ deviceId: 'headset-1' }]);
    expect(store.getState()).toMatchObject({ speakingHere: true, runningHere: false, micActive: true });
  });
});

describe('TranscriptStore account change', () => {
  test('reset drops the previous account\'s meetings, transcript and microphone but keeps the backend address', async () => {
    api.meetings = [meeting({ id: 'ada-1', status: 'ended' })];
    await store.setBackendUrl('http://example:4000');
    await store.startMeeting({ source: 'live' });
    api.segment({ meetingId: 'm1', segment: segment(1) });
    expect(store.getState().meetings).toHaveLength(1);

    store.reset();

    const after = store.getState();
    expect(after.meeting).toBeNull();
    expect(after.segments).toEqual([]);
    expect(after.meetings).toEqual([]);
    expect(after.runningHere).toBe(false);
    expect(after.micActive).toBe(false);
    expect(mic.stops).toBe(1);
    expect(after.backendUrl).toBe('http://example:4000');
  });

  test('a meeting list that was still loading when the account changed is not shown to the next account', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = api.list.bind(api);
    api.meetings = [meeting({ id: 'ada-private', status: 'ended' })];
    api.list = async () => {
      await gate;
      return slow();
    };
    const loading = store.refreshMeetings();
    store.reset();
    release();
    await loading;
    expect(store.getState().meetings).toEqual([]);
  });

  test('after a reset the store can start again for the next account', async () => {
    store.reset();
    api.meetings = [meeting({ id: 'bo-1', status: 'ended' })];
    await store.init();
    expect(store.getState().meetings.map((m) => m.id)).toEqual(['bo-1']);
  });

  test('applyBackendUrl tells the main process the saved address without needing a session', async () => {
    api = new FakeApi();
    storage.setItem(BACKEND_URL_KEY, 'http://example:5000');
    store = new TranscriptStore(api, mic, storage);
    await store.applyBackendUrl();
    expect(api.configuredWith).toEqual(['http://example:5000']);
    expect(api.calls).toEqual([]);
  });

  test('setBackendUrl can skip the meeting list, which needs a signed-in user', async () => {
    const before = api.calls.length;
    api.list = async () => {
      api.calls.push('list');
      return { meetings: [] };
    };
    expect(await store.setBackendUrl('http://example:6000', { refresh: false })).toBeNull();
    expect(api.calls.slice(before)).not.toContain('list');
  });
});
