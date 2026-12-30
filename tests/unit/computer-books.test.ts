import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/kits/computer/books/[file]/route";

// The student books (docs/books/*.js) add lessons 47 to 126 to docs/computer.html.
/* eslint-disable @typescript-eslint/no-explicit-any */
const docs = path.join(process.cwd(), "docs");
const html = readFileSync(path.join(docs, "computer.html"), "utf8");
const files = [...html.matchAll(/<script src="books\/([\w.]+)"><\/script>/g)].map((m) => m[1]);
const get = (file: string) => GET(new Request("http://lab.test"), { params: Promise.resolve({ file }) });

const win: any = { RADIX_BOOKS: [] };
for (const f of files) {
  new Function("window", `with(window){${readFileSync(path.join(docs, "books", f), "utf8")}\n}`)(win);
}
const text = (...a: unknown[]) => a.join(" ");
const api = { row: text, esc: String, big: text, chips: (l: unknown[]) => l.join(" "), tone() {}, running: () => false, SIM: { rng: () => () => 0.5 } };
const books = win.RADIX_BOOKS.map((make: any) => make(api)).filter((b: any) => b.lessons);

describe("computer lab student books", () => {
  it("serves every script that the page asks for, and nothing else", async () => {
    expect(files).toEqual(["shared.js", "mech.js", "rover.js", "launch.js", "syntax.js", "apex.js"]);
    for (const f of files) {
      const res = await get(f);
      expect(res.status, f).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/javascript");
      expect((await res.text()).length).toBeGreaterThan(1000);
    }
    for (const f of ["nope.js", "../computer.html", "..%2Fcomputer.html"]) expect((await get(f)).status, f).toBe(404);
  });

  it("has 16 classes in each book", () => {
    expect(books.map((b: any) => [b.id, b.lessons.length])).toEqual(["mech", "rover", "launch", "syntax", "apex"].map((id) => [id, 16]));
  });

  it.each(books.flatMap((b: any) => b.lessons.map((l: any) => [l.icon, l, b])) as [string, any, any][])("%s is complete", (icon, l, b) => {
    for (const k of ["title", "lede", "overview"]) expect(l[k]).toBeTruthy();
    expect(l.quiz).toHaveLength(2);
    for (const q of l.quiz) expect(q.o[q.a]).toBeTruthy();
    expect(l.terms.length).toBeGreaterThan(1);
    expect(l.goals.length).toBeGreaterThan(1);
    expect(b.guide[icon].summary).toBeTruthy();
    expect(b.icons[icon]).toBeTruthy();
    const S = Object.assign({ o: { ...l.defaults } }, l.make());
    expect(l.view(S).scene).toBeTruthy();
    expect(`${l.note(S)}${l.readout(S)}${JSON.stringify(l.controls(S))}`).not.toMatch(/undefined|NaN/);
  });
});
