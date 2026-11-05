import { describe, expect, test } from "bun:test";
import { InterimHub, type Interim } from "./interim";

const sample = (text: string): Interim => ({ speakerKey: null, text, startMs: 0, endMs: 1 });

describe("InterimHub", () => {
  test("delivers to listeners of that meeting only", () => {
    const hub = new InterimHub();
    const a: string[] = [];
    const b: string[] = [];
    hub.subscribe("m1", (i) => a.push(i.text));
    hub.subscribe("m2", (i) => b.push(i.text));
    hub.publish("m1", sample("x"));
    expect(a).toEqual(["x"]);
    expect(b).toEqual([]);
  });

  test("an unsubscribed listener hears nothing more", () => {
    const hub = new InterimHub();
    const heard: string[] = [];
    const stop = hub.subscribe("m1", (i) => heard.push(i.text));
    hub.publish("m1", sample("one"));
    stop();
    hub.publish("m1", sample("two"));
    expect(heard).toEqual(["one"]);
  });

  test("a listener that throws does not stop the others", () => {
    const hub = new InterimHub();
    const heard: string[] = [];
    hub.subscribe("m1", () => {
      throw new Error("boom");
    });
    hub.subscribe("m1", (i) => heard.push(i.text));
    expect(() => hub.publish("m1", sample("x"))).not.toThrow();
    expect(heard).toEqual(["x"]);
  });
});
