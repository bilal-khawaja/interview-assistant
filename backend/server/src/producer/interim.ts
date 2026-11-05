/**
 * A partial transcript of speech still being spoken. Unlike a segment it is never stored: the
 * next result replaces it, and the final segment for the same words supersedes it.
 */
export type Interim = {
  /** Whose speech this is; null when the transcriber could not say. */
  speakerKey: string | null;
  text: string;
  startMs: number;
  endMs: number;
};

export type InterimListener = (interim: Interim) => void;

/**
 * Hands interim text from the transcriber to the open transcript streams of a meeting.
 * Nothing is kept or replayed: a listener only sees what is published while it listens, and
 * a listener that throws never disturbs the publisher or the other listeners.
 */
export class InterimHub {
  private readonly listeners = new Map<string, Set<InterimListener>>();

  subscribe(meetingId: string, listener: InterimListener): () => void {
    let set = this.listeners.get(meetingId);
    if (!set) this.listeners.set(meetingId, (set = new Set()));
    const bucket = set;
    bucket.add(listener);
    return () => {
      bucket.delete(listener);
      if (bucket.size === 0 && this.listeners.get(meetingId) === bucket) this.listeners.delete(meetingId);
    };
  }

  publish(meetingId: string, interim: Interim): void {
    for (const listener of this.listeners.get(meetingId) ?? []) {
      try {
        listener(interim);
      } catch {
        // one broken listener must not stop the rest
      }
    }
  }
}
