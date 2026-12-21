import { parseInviteToken } from './invite-link';
import type {
  ApiResult,
  Meeting,
  MeetingChangedEvent,
  StartMeetingInput,
  StreamStatus,
  TranscriptInterim,
  TranscriptInterimEvent,
  TranscriptResetEvent,
  TranscriptSegment,
  TranscriptSegmentEvent,
  TranscriptStatusEvent,
} from '../types/transcript';

/** What the store needs from the main process. The app wires this to tipc. */
export interface TranscriptApi {
  configure(backendUrl: string): Promise<ApiResult<{ url: string }>>;
  health(): Promise<ApiResult<{ ok: true }>>;
  list(): Promise<ApiResult<{ meetings: Meeting[] }>>;
  active(): Promise<{ meeting: Meeting | null; owned: boolean; speaking: boolean }>;
  start(input: StartMeetingInput): Promise<ApiResult<{ meeting: Meeting }>>;
  join(token: string, speak: boolean): Promise<ApiResult<{ meeting: Meeting }>>;
  leave(meetingId: string): Promise<ApiResult<{ ok: true }>>;
  end(meetingId: string): Promise<ApiResult<{ meeting: Meeting }>>;
  subscribe(meetingId: string): Promise<ApiResult<{ meeting: Meeting }>>;
  unsubscribe(): Promise<unknown>;
  sendAudio(data: Uint8Array): Promise<unknown>;
  listen(handlers: {
    onSegment: (e: TranscriptSegmentEvent) => void;
    /** Optional: speech in progress, shown until the segment for it arrives. */
    onInterim?: (e: TranscriptInterimEvent) => void;
    onStatus: (e: TranscriptStatusEvent) => void;
    onReset: (e: TranscriptResetEvent) => void;
    onMeeting: (e: MeetingChangedEvent) => void;
  }): () => void;
}

export interface RunningMic {
  stop(): void;
}

export interface MicStarter {
  start(options: {
    deviceId?: string;
    onChunk: (chunk: Uint8Array) => void;
    onLevel: (level: number) => void;
    onEnded: (reason: string) => void;
  }): Promise<RunningMic>;
  describeError(error: unknown): string;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MeetingsState {
  /** The meeting on screen: live, or one opened from the list. */
  meeting: Meeting | null;
  segments: TranscriptSegment[];
  /** Speech in progress, at most one per speaker. Disposable: replaced by the next one or by the stored segment. */
  interims: TranscriptInterim[];
  status: StreamStatus | null;
  detail: string | null;
  /** This window started a meeting that is still running. */
  runningHere: boolean;
  /** This window sends its microphone into a meeting somebody else started. */
  speakingHere: boolean;
  starting: boolean;
  joining: boolean;
  ending: boolean;
  error: string | null;
  micActive: boolean;
  micLevel: number;
  meetings: Meeting[];
  listLoading: boolean;
  listError: string | null;
  backend: 'unknown' | 'ok' | 'down';
  backendError: string | null;
  backendUrl: string;
}

/** Errors that only mean the backend was briefly unreachable; they go away once it answers again. */
export function isConnectionError(message: string | null): boolean {
  return message !== null && /^(cannot reach the backend|the backend at .* did not answer in time)/.test(message);
}

export const BACKEND_URL_KEY = 'transcript.backendUrl';
export const MIC_DEVICE_KEY = 'transcript.micDeviceId';
export const DEFAULT_BACKEND_URL = 'http://127.0.0.1:3000';

/** Slack when matching partial text to the stored segment that covers it: both round to the millisecond. */
const INTERIM_OVERLAP_MS = 50;
/** How long partial text stays without a newer one or its segment. */
const INTERIM_TTL_MS = 5_000;

// Audio captured while the start request is in flight: five seconds is plenty for a click.
const MAX_PREBUFFER_CHUNKS = 50;

const initialState = (backendUrl: string): MeetingsState => ({
  meeting: null,
  segments: [], interims: [],
  status: null,
  detail: null,
  runningHere: false,
  speakingHere: false,
  starting: false,
  joining: false,
  ending: false,
  error: null,
  micActive: false,
  micLevel: 0,
  meetings: [],
  listLoading: false,
  listError: null,
  backend: 'unknown',
  backendError: null,
  backendUrl,
});

export class TranscriptStore {
  private state: MeetingsState;
  private readonly subscribers = new Set<() => void>();
  private mic: RunningMic | null = null;
  private started = false;
  private unlisten: (() => void) | null = null;
  private interimTimer: ReturnType<typeof setTimeout> | undefined;
  /** When each speaker's partial text last changed, for expiring stale ones. */
  private readonly interimAt = new Map<string | null, number>();
  /** Bumped by reset(), so an answer that was in flight for the previous account is dropped. */
  private epoch = 0;

  constructor(
    private readonly api: TranscriptApi,
    private readonly micStarter: MicStarter,
    private readonly storage: KeyValueStorage,
  ) {
    this.state = initialState(this.readStorage(BACKEND_URL_KEY) ?? DEFAULT_BACKEND_URL);
  }

  // --- external store contract (useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  };

  getState = (): MeetingsState => this.state;

  private set(patch: Partial<MeetingsState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.subscribers) listener();
  }

  private readStorage(key: string): string | null {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      this.storage.setItem(key, value);
    } catch {
      // storage unavailable: the choice just will not be remembered
    }
  }

  get savedMicDeviceId(): string | undefined {
    return this.readStorage(MIC_DEVICE_KEY) ?? undefined;
  }

  // --- lifecycle ---

  /** Connects to the main process, checks the backend and picks up a meeting already running. */
  async init(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.unlisten = this.api.listen({
      onSegment: (e) => this.onSegment(e),
      onInterim: (e) => this.onInterim(e),
      onStatus: (e) => this.onStatus(e),
      onReset: (e) => this.onReset(e),
      onMeeting: (e) => this.onMeeting(e),
    });
    await this.applyBackendUrl();
    await this.checkBackend();
    const active = await this.api.active();
    if (active.meeting && active.meeting.status !== 'ended') {
      await this.resume(active.meeting, active.owned, active.speaking);
    }
    await this.refreshMeetings();
  }

  /** Tells the main process which backend to talk to. Needed before anything, sign-in included. */
  async applyBackendUrl(): Promise<void> {
    const configured = await this.api.configure(this.state.backendUrl);
    if (configured.error !== undefined) this.set({ backend: 'down', backendError: configured.error });
  }

  dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
    clearTimeout(this.interimTimer);
    this.stopMic();
    this.started = false;
  }

  /**
   * Forgets the account's meetings and transcript (sign-out, or another account signing in).
   * The backend address is a device setting and stays.
   */
  reset(): void {
    this.epoch++;
    this.dispose();
    this.state = initialState(this.state.backendUrl);
    for (const listener of this.subscribers) listener();
  }

  /** A reloaded window re-attaches to the running meeting and restarts its microphone. */
  private async resume(meeting: Meeting, owned: boolean, speaking: boolean): Promise<void> {
    this.set({
      meeting,
      segments: [], interims: [],
      status: null,
      detail: null,
      runningHere: owned && meeting.status === 'live',
      speakingHere: speaking && meeting.status === 'live',
    });
    const result = await this.api.subscribe(meeting.id);
    if (result.error !== undefined) {
      this.set({ error: result.error });
      return;
    }
    if ((owned || speaking) && meeting.source === 'live' && meeting.status === 'live') {
      await this.startMic(this.savedMicDeviceId, () => true, []);
    }
  }

  async checkBackend(): Promise<boolean> {
    const result = await this.api.health();
    if (result.error !== undefined) {
      this.set({ backend: 'down', backendError: result.error });
      return false;
    }
    this.set({ backend: 'ok', backendError: null });
    return true;
  }

  /** Saves and applies a new backend URL. Returns an error message, or null on success. */
  async setBackendUrl(url: string, { refresh = true }: { refresh?: boolean } = {}): Promise<string | null> {
    const result = await this.api.configure(url);
    if (result.error !== undefined) return result.error;
    this.writeStorage(BACKEND_URL_KEY, result.url);
    this.set({ backendUrl: result.url });
    await this.checkBackend();
    if (refresh) await this.refreshMeetings();
    return null;
  }

  async refreshMeetings(): Promise<void> {
    const epoch = this.epoch;
    this.set({ listLoading: true });
    const result = await this.api.list();
    if (epoch !== this.epoch) return;
    if (result.error !== undefined) {
      this.set({ listLoading: false, listError: result.error, backend: 'down', backendError: result.error });
      return;
    }
    this.set({
      listLoading: false,
      listError: null,
      meetings: result.meetings,
      backend: 'ok',
      backendError: null,
      ...(isConnectionError(this.state.error) ? { error: null } : {}),
    });
  }

  clearError(): void {
    this.set({ error: null });
  }

  // --- meeting actions ---

  async startMeeting(input: StartMeetingInput, micDeviceId?: string): Promise<boolean> {
    if (this.state.starting || this.state.runningHere || this.state.speakingHere || this.state.joining) return false;
    this.set({ starting: true, error: null });

    // The microphone opens first, so a denied permission or missing device fails before any
    // meeting exists, and nothing said while the request is in flight is lost.
    const prebuffer: Uint8Array[] = [];
    let ready = false;
    if (input.source === 'live') {
      if (micDeviceId) this.writeStorage(MIC_DEVICE_KEY, micDeviceId);
      const ok = await this.startMic(micDeviceId, () => ready, prebuffer);
      if (!ok) {
        this.set({ starting: false });
        return false;
      }
    }

    const result = await this.api.start(input);
    if (result.error !== undefined) {
      this.stopMic();
      this.set({
        starting: false,
        error:
          result.status === 409
            ? 'A meeting is already running. End it before starting another.'
            : result.error,
      });
      return false;
    }

    ready = true;
    for (const chunk of prebuffer) void this.api.sendAudio(chunk).catch(() => undefined);
    prebuffer.length = 0;
    this.set({ starting: false, runningHere: true, meeting: result.meeting });
    void this.refreshMeetings();
    return true;
  }

  async endMeeting(): Promise<void> {
    const meeting = this.state.meeting;
    if (!meeting || this.state.ending) return;
    this.set({ ending: true, error: null });
    this.stopMic();
    const result = await this.api.end(meeting.id);
    if (result.error !== undefined) {
      this.set({ ending: false, error: result.error });
      return;
    }
    this.set({ ending: false, runningHere: false, meeting: result.meeting });
    void this.refreshMeetings();
  }

  /**
   * Joins a meeting through an invite link. With `speak` the microphone opens first, as when
   * starting a meeting, so a denied permission fails before anything is joined. Returns
   * whether the meeting was joined; the reason is in `error` otherwise.
   */
  async joinMeeting(link: string, { speak, micDeviceId }: { speak: boolean; micDeviceId?: string }): Promise<boolean> {
    const state = this.state;
    if (state.joining || state.starting) return false;
    if (state.runningHere || state.speakingHere) {
      this.set({ error: 'Leave or end your current meeting before joining another.' });
      return false;
    }
    const token = parseInviteToken(link);
    if (!token) {
      this.set({ error: 'That does not look like a meeting link. Paste the whole link you were sent.' });
      return false;
    }
    this.set({ joining: true, error: null });

    const prebuffer: Uint8Array[] = [];
    let ready = false;
    if (speak) {
      if (micDeviceId) this.writeStorage(MIC_DEVICE_KEY, micDeviceId);
      if (!(await this.startMic(micDeviceId, () => ready, prebuffer))) {
        this.set({ joining: false });
        return false;
      }
    }

    let result: ApiResult<{ meeting: Meeting }>;
    try {
      result = await this.api.join(token, speak);
    } catch (error) {
      // The main process did not answer: typically an old one that has not been restarted.
      this.stopMic();
      this.set({
        joining: false,
        error: `Could not join. Quit the app completely and start it again. (${error instanceof Error ? error.message : String(error)})`,
      });
      return false;
    }
    if (result.error !== undefined) {
      this.stopMic();
      this.set({
        joining: false,
        error:
          result.status === 404
            ? 'This invite link is invalid, has expired, or is no longer available.'
            : result.status === 429
              ? 'Too many attempts. Wait a minute and try again.'
              : result.error,
      });
      return false;
    }

    const { meeting } = result;
    if (meeting.role === 'owner') {
      // The link belongs to this account's own meeting (typically the same account is signed in
      // on both apps). Nothing was joined, so let go of it rather than follow it as a second view.
      this.stopMic();
      if (!this.state.runningHere) await this.api.unsubscribe();
      this.set({
        joining: false,
        error: 'This is your own meeting, so you are already its host. Sign in as another account to join it.',
      });
      return false;
    }
    // The microphone can die while the join request is in flight (unplugged, permission revoked).
    // Then the meeting is still joined, but only as a listener: nothing is being said from here.
    const speaking = speak && this.state.micActive && meeting.status === 'live' && meeting.source === 'live';
    ready = true;
    if (speaking) for (const chunk of prebuffer) void this.api.sendAudio(chunk).catch(() => undefined);
    else this.stopMic();
    prebuffer.length = 0;
    this.set({
      joining: false,
      meeting,
      segments: [], interims: [],
      status: null,
      detail: null,
      speakingHere: speaking,
    });
    void this.refreshMeetings();
    return true;
  }

  /** Leaves the meeting on screen, which must be one joined through a link. */
  async leaveMeeting(): Promise<void> {
    const meeting = this.state.meeting;
    if (!meeting || meeting.role !== 'participant' || this.state.ending) return;
    this.set({ ending: true, error: null });
    this.stopMic();
    const result = await this.api.leave(meeting.id);
    if (result.error !== undefined) {
      this.set({ ending: false, error: result.error });
      return;
    }
    await this.api.unsubscribe();
    this.set({ ending: false, speakingHere: false, meeting: null, segments: [], interims: [], status: null, detail: null });
    void this.refreshMeetings();
  }

  /** Shows a stored or finished meeting. Not allowed while this window is running or speaking in one. */
  async openMeeting(meetingId: string): Promise<void> {
    if (this.state.runningHere || this.state.speakingHere) return;
    this.set({ segments: [], interims: [], status: null, detail: null, error: null });
    const epoch = this.epoch;
    const result = await this.api.subscribe(meetingId);
    if (epoch !== this.epoch) return;
    if (result.error !== undefined) {
      this.set({ error: result.error });
      return;
    }
    this.set({ meeting: result.meeting });
  }

  async closeMeeting(): Promise<void> {
    if (this.state.runningHere || this.state.speakingHere) return;
    await this.api.unsubscribe();
    this.set({ meeting: null, segments: [], interims: [], status: null, detail: null });
  }

  // --- microphone ---

  private async startMic(
    deviceId: string | undefined,
    isReady: () => boolean,
    prebuffer: Uint8Array[],
  ): Promise<boolean> {
    this.stopMic();
    try {
      this.mic = await this.micStarter.start({
        deviceId,
        onChunk: (chunk) => {
          if (!isReady()) {
            if (prebuffer.length < MAX_PREBUFFER_CHUNKS) prebuffer.push(chunk);
            return;
          }
          void this.api.sendAudio(chunk).catch(() => undefined);
        },
        onLevel: (level) => this.set({ micLevel: level }),
        onEnded: (reason) => {
          this.stopMic();
          // A participant whose microphone died is no longer speaking, only following along.
          const joined = this.state.meeting?.role === 'participant';
          this.set({ error: reason, ...(joined ? { speakingHere: false } : {}) });
        },
      });
    } catch (error) {
      this.set({ error: this.micStarter.describeError(error) });
      return false;
    }
    this.set({ micActive: true });
    return true;
  }

  private stopMic(): void {
    this.mic?.stop();
    this.mic = null;
    if (this.state.micActive || this.state.micLevel !== 0) this.set({ micActive: false, micLevel: 0 });
  }

  // --- events from the main process ---

  private onMeeting({ meeting }: MeetingChangedEvent): void {
    const switched = this.state.meeting?.id !== meeting.id;
    this.set({
      meeting,
      ...(switched ? { segments: [], interims: [], status: null, detail: null } : {}),
    });
    if (meeting.status === 'ended') this.onMeetingOver(meeting.id);
  }

  private onStatus({ meetingId, status, detail }: TranscriptStatusEvent): void {
    if (this.state.meeting?.id !== meetingId) return;
    this.set({
      status,
      detail: detail ?? null,
      // Hearing from the server again proves it is reachable, so a stale "cannot reach" notice goes.
      ...(status === 'live'
        ? { backend: 'ok' as const, backendError: null, ...(isConnectionError(this.state.error) ? { error: null } : {}) }
        : {}),
    });
    if (status === 'ended') this.onMeetingOver(meetingId);
    if (status === 'removed') this.onRemoved();
  }

  /** The owner took this account out of the meeting: let go of it and say why. */
  private onRemoved(): void {
    this.stopMic();
    this.set({
      meeting: null,
      segments: [], interims: [],
      status: null,
      detail: null,
      speakingHere: false,
      error: 'You were removed from this meeting.',
    });
    void this.refreshMeetings();
  }

  private onMeetingOver(meetingId: string): void {
    if (this.state.meeting?.id !== meetingId) return;
    if (this.state.runningHere || this.state.speakingHere) {
      this.stopMic();
      this.set({ runningHere: false, speakingHere: false });
    }
    void this.refreshMeetings();
  }

  private onSegment({ meetingId, segment }: TranscriptSegmentEvent): void {
    if (this.state.meeting?.id !== meetingId) return;
    const last = this.state.segments.at(-1);
    if (last && segment.seq <= last.seq) return;
    // The stored segment replaces the speaker's partial text for the words it covers. Partial
    // text that starts after the segment ends belongs to what is still being said, and stays.
    const interims = this.state.interims.filter(
      (i) => i.speakerKey !== segment.speakerKey || i.startMs >= segment.endMs - INTERIM_OVERLAP_MS,
    );
    this.set({
      segments: [...this.state.segments, segment],
      ...(interims.length !== this.state.interims.length ? { interims } : {}),
    });
  }

  private onInterim({ meetingId, interim }: TranscriptInterimEvent): void {
    if (this.state.meeting?.id !== meetingId) return;
    if (!interim.text.trim()) return;
    // Text the stored transcript already covers (a late partial after its segment) is not shown.
    const covered = this.state.segments.some(
      (s) => s.speakerKey === interim.speakerKey && s.endMs - INTERIM_OVERLAP_MS > interim.startMs,
    );
    if (covered) return;
    const others = this.state.interims.filter((i) => i.speakerKey !== interim.speakerKey);
    this.interimAt.set(interim.speakerKey, Date.now());
    this.set({ interims: [...others, interim] });
    this.scheduleInterimExpiry();
  }

  /** A partial that never gets its segment (a silent stretch, a dropped link) must not linger. */
  private scheduleInterimExpiry(): void {
    clearTimeout(this.interimTimer);
    this.interimTimer = setTimeout(() => {
      const cutoff = Date.now() - INTERIM_TTL_MS;
      const fresh = this.state.interims.filter((i) => (this.interimAt.get(i.speakerKey) ?? 0) > cutoff);
      if (fresh.length !== this.state.interims.length) this.set({ interims: fresh });
      if (fresh.length > 0) this.scheduleInterimExpiry();
    }, INTERIM_TTL_MS);
  }

  private onReset({ meetingId }: TranscriptResetEvent): void {
    if (this.state.meeting?.id !== meetingId) return;
    this.set({ segments: [], interims: [] });
  }
}
