import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The Computer lab is one standalone page (docs/computer.html). Its simulations and lessons
// contain no DOM or 3D code, so they are lifted out by their markers and run here.
/* eslint-disable @typescript-eslint/no-explicit-any */
const html = readFileSync(path.join(process.cwd(), "docs", "computer.html"), "utf8");
const source = html.slice(html.indexOf("/* SIM-START"), html.indexOf("/* LESSONS-END */"));
const { SIM, LESSONS, HUNT } = new Function(
  `const esc=s=>String(s).replace(/</g,'&lt;');${source};return {SIM,LESSONS,HUNT};`,
)() as { SIM: any; LESSONS: any[]; HUNT: string[] };

const run = (cells: unknown[]) => {
  const cpu = SIM.cpuNew(cells);
  for (let i = 0; i < 5000 && !cpu.halted; i++) SIM.cpuStep(cpu);
  return cpu;
};

describe("computer lab simulations", () => {
  it("compiles sums that give the same answer when the CPU runs them", () => {
    for (const [sum, value] of [["3 + 4 * 2", 11], ["(1+2)*(3+4)", 21], ["20-3-4", 13], ["2*(3+(4-(5-1)))", 6]] as const) {
      for (const optimise of [false, true]) expect(run(SIM.compile(sum, optimise).cells).out, sum).toEqual([value]);
    }
    for (const bad of ["", "2 +", "(1", "3 4", "x + 1"]) expect(SIM.compile(bad).ok, bad).toBe(false);
  });

  it("explains program mistakes instead of crashing", () => {
    expect(SIM.assemble("SET 1\nJUMPP 2")).toMatchObject({ ok: false, line: 2 });
    expect(SIM.assemble("LOAD nowhere")).toMatchObject({ ok: false, line: 1 });
    expect(SIM.assemble("constructor: LOAD constructor").ok).toBe(true);
    expect(run(SIM.assemble("SET 1").cells).error).toMatch(/HALT/);
  });

  it("finds the quickest route and copes with cut cables", () => {
    expect(SIM.route("laptop", "web").ms).toBe(50);
    expect(SIM.route("laptop", "web", ["r1-r2"]).path).toEqual(["laptop", "home", "r1", "r3", "r4", "web"]);
    expect(SIM.route("laptop", "web", ["r2-r4", "r3-r4"])).toBeNull();
  });

  it("delivers every packet whole, even with loss", () => {
    for (let seed = 1; seed < 20; seed++) {
      const p = SIM.packetsNew("नमस्ते from class 7 😀"), rand = SIM.rng(seed);
      for (let i = 0; i < 1000 && !p.done; i++) SIM.packetStep(p, { loss: 50, cut: [] }, rand);
      expect(p.parts.map((_: string, i: number) => p.got[i]).join("")).toBe("नमस्ते from class 7 😀");
    }
  });

  it("shares every turn out and finishes all the work", () => {
    for (const cores of [1, 2, 3, 4]) for (const slice of [1, 2, 3, 4]) {
      const s = SIM.schedNew({ cores, slice });
      while (SIM.schedTick(s));
      expect(s.log.flat().filter((t: number | null) => t !== null)).toHaveLength(20);
    }
  });

  it("never fills RAM past its size", () => {
    const m = SIM.memNew({ ram: 8, drive: "hdd" });
    for (const a of SIM.APPS) { SIM.memOpen(m, a.id); expect(SIM.memUsed(m)).toBeLessThanOrEqual(8); }
    expect(m.swapped.length).toBeGreaterThan(0);
  });

  it("moves out the app used longest ago, and charges for writing it", () => {
    const m = SIM.memNew({ ram: 8, drive: "nvme" });
    for (const id of ["browser", "music", "browser", "game"]) SIM.memOpen(m, id);
    expect(m.swapped.map((a: { id: string }) => a.id)).toEqual(["music", "browser"]);
    expect(m.last.out).toBeGreaterThan(0);
    const roomy = SIM.memNew({ ram: 8, drive: "nvme" });
    for (const id of ["browser", "music", "browser", "video"]) SIM.memOpen(roomy, id);
    expect(roomy.swapped.map((a: { id: string }) => a.id)).toEqual(["music"]);
  });

  it("grows the packet window when all is well and shrinks it after a loss", () => {
    const calm = SIM.packetsNew("x".repeat(48));
    const sizes: number[] = [];
    do { SIM.packetStep(calm, { loss: 0, cut: [] }, SIM.rng(1)); sizes.push(calm.last.batch.length); } while (!calm.done);
    expect(sizes).toEqual([2, 4, 6]);
    const bad = SIM.packetsNew("x".repeat(48));
    SIM.packetStep(bad, { loss: 0, cut: [] }, SIM.rng(1));
    expect(bad.win).toBe(4);
    SIM.packetStep(bad, { loss: 100, cut: [] }, SIM.rng(1));
    expect(bad.win).toBe(2);
    expect(bad.ms).toBeGreaterThan(300);
  });

  it("keeps the address and data registers in step, and reports overflow", () => {
    const cpu = SIM.cpuNew(SIM.assemble("LOAD a\nMUL a\nHALT\na: DATA 999").cells);
    for (let i = 0; i < 3; i++) SIM.cpuStep(cpu);
    expect(cpu).toMatchObject({ mar: 3, mdr: "999", acc: 999, overflow: false });
    for (let i = 0; i < 3; i++) SIM.cpuStep(cpu);
    expect(cpu).toMatchObject({ acc: (998001 << 16) >> 16, overflow: true });
    expect(SIM.encode({ op: "LOAD", arg: 10 })).toBe("01 000A");
  });

  it("times a page load by distance, bandwidth and retries", () => {
    const total = (o: object) => SIM.webPlan({ site: "school.example", https: true, server: true, ...o }).steps.reduce((s: number, x: { ms: number }) => s + x.ms, 0);
    expect(total({ https: false })).toBe(total({}) - 100);
    expect(total({ cached: true })).toBe(total({}) - 115);
    expect(total({ link: "slow" })).toBeGreaterThan(total({ link: "fibre" }) + 2000);
    expect(total({ server: false })).toBe(115 + 7000);
  });
});

// Runs a program for the robot and returns how it ended.
const OPEN = ["R......", ".......", ".......", ".......", "......F"];
const robot = (src: string, map = OPEN) => {
  const b = SIM.botNew(SIM.pyParse(src), map);
  while (SIM.botStep(b));
  return b;
};

describe("coding lessons: the small Python", () => {
  it("gives the answers Python gives", () => {
    const cases: [string, string[]][] = [
      ["print(2 + 3 * 4, (2 + 3) * 4, 20 - 3 - 4)", ["14 20 13"]],
      ["print(-7 // 2, -7 % 3, 7 % -3)", ["-4 2 -2"]],
      ['print("a" + str(1), 1 == "1", not 0, None0)'.replace(", None0", ""), ["a1 False True"]],
      ["print(0 or 5, 3 and 0, not 1 == 2)", ["5 0 True"]],
      ["for i in range(5, 0, -2):\n  print(i)", ["5", "3", "1"]],
      ["for i in range(5):\n    if i == 1:\n        continue\n    if i == 3:\n        break\n    print(i)", ["0", "2"]],
      ["x = 1\ndef f(n):\n    x = n\n    return x * 2\nprint(f(4), x)", ["8 1"]],
      ["def f(n):\n    if n < 2:\n        return 1\n    return n * f(n - 1)\nprint(f(5))", ["120"]],
      ["age = 9\nif age < 5:\n\tprint(1)\nelif age < 13:\n\tprint(2)\nelse:\n\tprint(3)", ["2"]],
      ["constructor = 1\nprint(constructor)  # a comment", ["1"]],
      ['print("# not a comment", \'x\')', ["# not a comment x"]],
      ["print(“curly”)", ["curly"]],
    ];
    for (const [src, out] of cases) expect(robot(src), src).toMatchObject({ error: null, out });
  });

  it("moves, turns and senses", () => {
    expect(robot("forward(6)\nright()\nforward(4)")).toMatchObject({ x: 6, y: 4, win: true });
    expect(robot("left()\nprint(wall_ahead())")).toMatchObject({ out: ["True"], win: false });
    expect(robot("forward(7)")).toMatchObject({ x: 6, bump: true, line: 1 });
  });

  it("explains mistakes on the right line instead of crashing", () => {
    for (const [src, line, words] of [
      ["for i in range(3)\n    forward()", 1, /colon/], ["for i in range(3):\nforward()", 1, /indented/], ["forward()\n  left()", 2, /too far/],
      ["forward", 1, /brackets/], ["left()\nforwrad()", 2, /Did you mean forward/], ["if x = 3:\n    left()", 1, /==/], ["print(hello)", 1, /quotes/],
      ["print(1 + 'a')", 1, /str\(\)/], ["pick()", 1, /no gem/], ["else:\n    left()", 1, /no “if”/], ["print((1)", 1, /never closed/], ["print('a)", 1, /never ends/],
      ["hop()\ndef hop():\n    left()", 1, /before it is made/], ["def f(n):\n    left()\nf()", 3, /needs 1 value/], ["return 3", 1, /inside a function/], ["x = 1 // 0", 1, /divided/],
      ["x = 1\ndef f():\n    x = x + 1\nf()", 3, /inside this function/], ["forward = 3", 1, /already a command/], ["whlie True:\n    left()", 1, /while/], ["x = " + "(".repeat(900), 1, /complicated/],
    ] as [string, number, RegExp][]) {
      const p = SIM.pyParse(src), b = robot(src);
      expect(p.ok ? b.error : p.error, src).toMatch(words);
      expect(p.ok ? b.line : p.line, src).toBe(line);
    }
    expect(SIM.pyParse("# only a note")).toMatchObject({ ok: false, line: 0 });
  });

  it("always stops, even when the program never would", () => {
    expect(robot("while True:\n    left()").error).toMatch(/for ever/);
    expect(robot("x = 0\nwhile True:\n    x = x + 1").error).toMatch(/400 steps/);
    expect(robot("def f():\n    f()\nf()").error).toMatch(/never stops/);
    expect(robot('t = "ab"\nwhile True:\n    t = t + t').error).toMatch(/too long/);
    expect(robot("x = 9\nwhile True:\n    x = x * x").error).toMatch(/too big/);
    expect(robot("x = " + "1 + ".repeat(480) + "1\nprint(x)").done).toBe(true);
  });

  it("builds a working program from button presses alone", () => {
    const L = LESSONS.find((l) => l.icon === "ifs")!, S = Object.assign({ o: { ...L.defaults } }, L.make(L.defaults));
    for (const id of ["clear", "add-while", "add-wall", "add-right", "add-else", "add-fwd"]) L.press(S, id);
    expect(S.o.src).toBe("while not at_flag():\n    if wall_ahead():\n        right()\n    else:\n        forward()");
    while (SIM.botStep(S.b));
    expect(S.b.win).toBe(true);
    for (const id of ["out", "out", "add-left"]) L.press(S, id);
    expect(S.o.src.split("\n").pop()).toBe("left()");
  });

  it("starts every task with a hint, and none is solved before the student begins", () => {
    for (const L of LESSONS.filter((l) => l.code)) for (const [k, t] of Object.entries<any>(L.tasks)) {
      expect(t.map.map((r: string) => r.length), k).toEqual([7, 7, 7, 7, 7]);
      expect(t.map.join("").split("R")).toHaveLength(2);
      const met: string[] = [], o = { ...L.defaults, task: k, src: t.src }, S = Object.assign({ o }, L.make(o));
      expect(L.note(S)).toContain(t.ask);
      while (L.step(S, { goal: (g: string) => met.push(g) }));
      expect(met, `${L.icon} ${k}`).toEqual([]);
    }
  });
});

// The teacher's Solutions tab. Its data sits outside the lessons block, between these two lines.
const SOLUTIONS = new Function(
  `${html.slice(html.indexOf("const SOLUTIONS={"), html.indexOf("const TABS="))};return SOLUTIONS;`,
)() as Record<string, Record<string, any>>;

// Runs one solution the way the "Try this way" button does.
const attempt = (L: any, task: string, code: string, setup: object = {}) => {
  const o = { ...L.defaults, task };
  L.onTask?.(o, L.tasks[task]);
  Object.assign(o, setup, { src: code });
  const S = Object.assign({ o }, L.make(o)), met = new Set<string>();
  for (let i = 0; i < 500 && L.step(S, { goal: (g: string) => met.add(g) }); i++);
  return { S, met };
};

describe("coding lessons: solutions tab", () => {
  const coding = LESSONS.filter((l) => l.code);
  it("has solutions for every task", () => {
    expect(Object.keys(SOLUTIONS).sort()).toEqual(coding.map((l) => l.icon).sort());
    for (const L of coding) expect(Object.keys(SOLUTIONS[L.icon]).sort(), L.icon).toEqual(Object.keys(L.tasks).sort());
  });
  it("offers only code that works, and mistakes that really fail", () => {
    for (const L of coding) for (const [task, d] of Object.entries(SOLUTIONS[L.icon])) {
      const free = task === "free" || L.icon === "build"; // their goals need the student's own level or ideas
      for (const w of d.ways) {
        const { S, met } = attempt(L, task, w.code, w.setup);
        expect(S.p.ok && !S.b.error, `${L.icon} ${task} ${w.label}`).toBe(true);
        if (!free) expect(met.size, `${L.icon} ${task} ${w.label}`).toBeGreaterThan(0);
      }
      const { S, met } = attempt(L, task, d.commonMistake.code, d.commonMistake.setup);
      expect(!S.p.ok || !!S.b.error || S.b.ranRed || met.size === 0, `${L.icon} ${task} mistake`).toBe(true);
    }
  });
});

// How a student would meet every goal: options to set, buttons to press, then run to the end.
type Move = { set?: Record<string, unknown>; press?: string[]; pick?: string[]; steps?: number; then?: (S: any) => void };
const solve = (icon: string, task: string): Move => {
  const w = SOLUTIONS[icon][task].ways[0];
  return { set: { task, ...w.setup, src: w.code }, steps: 400 };
};
const WAYS: Record<string, Move[]> = {
  io: [{ steps: 20 }, { set: { job: "song" }, steps: 20 }],
  bits: [{ press: ["bit6", "bit0"] }, { press: ["bit7", "bit6", "bit5", "bit4", "bit3", "bit2", "bit1", "bit0"] }, { press: ["bit3", "bit2", "bit0"] }],
  gate: [{ steps: 4 }, { set: { gate: "XOR" }, steps: 4 }],
  pc: [{ set: { explode: true }, steps: 8 }, { set: { hunt: true }, pick: HUNT }],
  cpu: [{ set: { prog: "count" }, steps: 200 }, { set: { src: "SET 42\nOUT\nHALT" }, steps: 20 }],
  ram: [{ steps: 4 }, { set: { ram: 16 }, steps: 4 }, { press: ["cut"] }],
  boot: [{ steps: 20 }, { set: { ram: false }, steps: 20 }, { set: { drive: false }, steps: 20 }],
  os: [{ steps: 40 }, { set: { cores: 4 }, steps: 40 }, { set: { slice: 4 }, steps: 40 }],
  code: [{ set: { sum: "(1+2)*3" }, steps: 100 }, { set: { opt: true }, steps: 100 }],
  web: [{ steps: 20 }, { steps: 20 }, { set: { server: false }, steps: 20 }],
  packet: [{ set: { loss: 20 }, press: ["cut-r1-r2"], steps: 500 }],
  lock: [{ steps: 9 }, { set: { https: true, msg: "Meet at 5" }, steps: 9 }],
  learn: [{ steps: 60 }, { set: { data: "ring", hidden: 4 }, steps: 60 }, { set: { data: "wrong" }, steps: 60 }],
  nn: [{ steps: 40, press: [], then: (S) => { S.after = ["pic-X"]; } }, { steps: 40, then: (S) => { S.px = S.px.map((_: number, i: number) => +(i >= 15)); } }],
  chat: [{ steps: 24 }, { set: { temp: 0 }, steps: 24 }, { set: { text: "one two three one two four one two three. Red red blue red blue green." }, steps: 24 }],
  trip: [{ steps: 20 }, { set: { q: "What is rain?" }, steps: 20 }],
  seq: [{ press: ["add-fwd", "add-fwd"], steps: 99 }, { set: { task: "corner", src: "forward(3)\npick()\nright()\nforward(2)" }, steps: 99 }, { set: { src: "forward(9)" }, steps: 99 }],
  vars: [{ set: { src: "steps = 4\nforward(steps)" }, steps: 99 }, { set: { task: "count", src: "gems = 0\nfor i in range(2):\n    forward(2)\n    pick()\n    gems += 1\nforward(2)\nprint(gems)" }, steps: 99 }, { set: { task: "hello", src: 'name = "Radix"\nprint("Hello", name)' }, steps: 99 }],
  loops: [{ set: { src: "for i in range(6):\n    forward()" }, steps: 99 }, { set: { task: "stairs", src: "for i in range(4):\n    forward()\n    right()\n    forward()\n    left()" }, steps: 99 }, { set: { task: "until", src: "while not at_flag():\n    forward()" }, steps: 99 }],
  ifs: [{ set: { src: "while not at_flag():\n    if wall_ahead():\n        right()\n    else:\n        forward()" }, steps: 200 }, { set: { task: "gems", src: "while not at_flag():\n    forward()\n    if on_gem():\n        pick()" }, steps: 99 }, { set: { task: "price", src: 'age = 20\nif age < 13:\n    print("Half price")\nelse:\n    print("Full price")' }, steps: 99 }],
  funcs: [{ set: { src: "def hop():\n    forward(3)\n    pick()\n    right()\n\nhop()\nhop()\nhop()" }, steps: 99 }, { set: { task: "side", src: "def side(n):\n    forward(n)\n    pick()\n    right()\n\nside(5)\nside(3)\nside(5)" }, steps: 99 }, { set: { task: "ret", src: "def double(n):\n    return n * 2\n\nprint(double(21))" }, steps: 99 }],
  debug: [{ set: { src: "for i in range(3):\n    forward()" }, steps: 99 }, { set: { task: "turn", src: "forward(2)\nright()\nforward()\npick()\nforward(2)" }, steps: 99 }, { set: { task: "off", src: "for i in range(5):\n    forward()\n    pick()\nforward()" }, steps: 99 }],
  build: [{ set: { task: "edge" }, pick: ["t11", "t12", "t13", "t21"], steps: 300 }],
  car: [solve("car", "red"), solve("car", "detour"), solve("car", "switch")],
  alarm: [solve("alarm", "belt"), solve("alarm", "porch"), solve("alarm", "weather")],
  vacuum: [solve("vacuum", "hall"), solve("vacuum", "any"), solve("vacuum", "bedroom")],
  lists: [solve("lists", "pack"), solve("lists", "gems"), solve("lists", "snacks")],
  pattern: [solve("pattern", "stripe"), solve("pattern", "square"), solve("pattern", "cross")],
  dice: [solve("dice", "roll"), solve("dice", "lucky"), solve("dice", "guess")],
  billboard: [solve("billboard", "fix"), solve("billboard", "bitmap"), solve("billboard", "digit"), solve("billboard", "own")],
};

describe("computer lab lessons", () => {
  it("covers all six topics", () => {
    expect(LESSONS).toHaveLength(30);
    expect([...new Set(LESSONS.map((l) => l.track))]).toEqual(["fun", "hw", "sw", "net", "ai", "code"]);
  });

  it.each(LESSONS.map((l) => [l.icon as string, l]))("%s: every goal can be met and every step has words", (icon, L) => {
    for (const z of L.quiz) expect(z.o[z.a]).toBeTruthy();
    const met = new Set<string>();
    const fx = { send() {}, now() {}, goal: (id: string) => { expect(L.goals.map((g: string[]) => g[0])).toContain(id); met.add(id); } };
    const show = (S: any) => { expect(L.note(S)).toBeTruthy(); expect(`${L.note(S)}${L.readout(S)}`).not.toMatch(/undefined|NaN/); L.controls(S); expect(L.view(S).scene).toBeTruthy(); };
    for (const m of WAYS[icon]) {
      const o = { ...L.defaults };
      for (const [k, v] of Object.entries(m.set ?? {})) { o[k] = v; L.opt?.(o, k); }
      const S = Object.assign({ o }, L.make(o));
      show(S);
      for (const k of Object.keys(m.set ?? {})) L.change?.(S, k, fx);
      for (const p of m.press ?? []) { L.press(S, p, fx); show(S); }
      for (const p of m.pick ?? []) { L.pick(S, p, fx); show(S); }
      for (let i = 0; i < (m.steps ?? 0); i++) { const more = L.step(S, fx); show(S); if (!more) break; }
      if (m.then) { m.then(S); for (const p of S.after ?? []) L.press(S, p, fx); L.check(S, fx); show(S); }
    }
    expect([...met].sort()).toEqual(L.goals.map((g: string[]) => g[0]).sort());
  });
});
