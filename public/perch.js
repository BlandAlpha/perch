(function () {
  const pi = Math.PI,
    c = Math.cos,
    s = Math.sin,
    cl = (x) => Math.max(0, Math.min(1, x)),
    smooth = (x) => cl(x) ** 2 * (3 - 2 * cl(x)),
    ease = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4);
  const R = 50.125,
    h = 4.5,
    N = Math.sqrt(3) / 2,
    D0 = 62.5;
  function profile(D) {
    const off = 35 + h - D / 2,
      along = Math.sqrt((R - h) ** 2 - off ** 2);
    const x = N * off + along / 2,
      y = -off / 2 + N * along;
    return {
      x,
      y,
      a: (x * R) / (R - h),
      b: (y * R) / (R - h) - D,
      m: x - N * h,
      e: y - D + h / 2,
    };
  }
  function shape(D) {
    const { a, b, m, e } = profile(D);
    return (
      "M" +
      [-a, b] +
      "A" +
      [R, R, 0, 1, 1, a, b] +
      "A" +
      [h, h, 0, 0, 1, m, e] +
      "L" +
      [6, -70 + 12 * N] +
      "Q0 -70 " +
      [-6, -70 + 12 * N] +
      "L" +
      [-m, e] +
      "A" +
      [h, h, 0, 0, 1, -a, b] +
      "Z"
    );
  }
  const base = shape(D0);
  function solid(thickness) {
    const { x, y } = profile(D0),
      a = Math.atan2(y, x),
      loops = [];
    for (let side of [-1, 1])
      for (let k = 0; k <= 5; k++) {
        const t = ((side < 0 ? 5 - k : k) * pi) / 10,
          z = side * (thickness / 2 - 3 + 3 * s(t)),
          d = 3 * (1 - c(t)),
          loop = [];
        function arc(ox, oy, r, u, v, n) {
          for (let i = 0; i < n; i++) {
            let f = u + ((v - u) * i) / n;
            loop.push([ox + r * c(f), oy + r * s(f), z]);
          }
        }
        arc(0, -D0, R - d, pi - a, 2 * pi + a, 120);
        arc(x, y - D0, h - d, a, (5 * pi) / 6, 16);
        for (let j = 0; j <= 24; j++) {
          let u = 1 - j / 12,
            l = Math.sqrt(1 + 3 * u * u);
          loop.push([
            6 * u + (d * 2 * N * u) / l,
            -70 + 6 * N * (1 + u * u) - d / l,
            z,
          ]);
        }
        arc(-x, y - D0, h - d, pi / 6, pi - a, 16);
        loops.push(loop);
      }
    return loops;
  }
  function project(rings, turn, perspective) {
    if (!turn) return base;
    const co = c(turn),
      si = s(turn);
    // Turn about the local radial axis. Fade perspective at the two registration poses.
    const points = rings.map((loop) =>
      loop.map(([x, y, z]) => {
        const X = co * x + si * z,
          Z = co * z - si * x;
        const scale = 1 / (1 - (Z * si * perspective) / 255);
        return [X * scale, (y + 62.5) * scale - 62.5];
      }),
    );
    function polygon(p) {
      return (
        "M" +
        p
          .map(
            (v) =>
              Math.round(v[0] * 1000) / 1000 +
              "," +
              Math.round(v[1] * 1000) / 1000,
          )
          .join("L") +
        "Z"
      );
    }
    let path =
      Math.abs(co) < 1e-8
        ? ""
        : polygon(co > 0 ? points.at(-1) : points[0].slice().reverse());
    for (let k = 1; k < points.length; k++) {
      const A = points[k - 1],
        B = points[k],
        n = A.length;
      let front = [],
        back = [];
      for (let i = 0; i <= n; i++) {
        let j = (i + 1) % n;
        if (
          i < n &&
          (A[j][0] - A[i][0]) * (B[i][1] - A[i][1]) -
            (A[j][1] - A[i][1]) * (B[i][0] - A[i][0]) >
            0
        ) {
          if (!front.length) {
            front.push(A[i]);
            back.push(B[i]);
          }
          front.push(A[j]);
          back.push(B[j]);
        } else if (front.length) {
          path += polygon(front.concat(back.reverse()));
          front = [];
          back = [];
        }
      }
    }
    return path;
  }

  class Arm {
    constructor(rand) {
      this.rand = rand;
      this.r = this.turn = this.spin = 0;
      this.delay = rand() * 0.34;
    }
    step(dt, exit) {
      if (!this.action) {
        if (exit && !this.r) return;
        if (!exit && (this.delay -= dt) > 0) return;
        let turn =
          !exit && !this.lastTurn && this.rand() < (this.r ? 0.82 : 0.43);
        this.action = turn
          ? this.rand() < 0.36
            ? "spin"
            : "flip"
          : this.r
            ? "return"
            : "out";
        if (this.action === "spin") this.direction = this.rand() < 0.5 ? -1 : 1;
        this.from = this.r;
        this.to = turn ? this.r : this.r ? 0 : 15 + this.rand() * 10;
        this.duration =
          (this.action === "spin" ? 0.88 : turn ? 0.78 : 0.37) +
          this.rand() * 0.31;
        this.u = 0;
      }
      this.u = cl(this.u + dt / this.duration);
      this.r = this.from + (this.to - this.from) * ease(this.u);
      if (this.action === "flip") this.turn = pi * smooth(this.u);
      if (this.action === "spin")
        this.spin =
          this.direction *
          2 *
          pi *
          this.u ** 3 *
          (10 - 15 * this.u + 6 * this.u ** 2);
      if (this.u === 1) {
        this.lastTurn = this.action === "flip" || this.action === "spin";
        this.action = null;
        this.turn = this.spin = 0;
        this.r = this.to;
        this.delay = 0.04 + this.rand() * 0.23;
      }
    }
  }
  class PerchMotion {
    constructor(rand = Math.random) {
      this.rand = rand;
      this.perspective = 1;
      this.thickness = 27;
      this.target = "idle";
      this.enter("idle");
    }
    set thickness(v) {
      this.depth = v;

      this.mesh = solid(v);
    }
    set(mode) {
      if (!["idle", "working", "loading"].includes(mode)) throw Error(mode);
      this.target = mode;
    }
    enter(mode) {
      this.mode = mode;
      this.t = 0;
      this.stop = null;
      this.arms = [0, 1, 2].map(() => new Arm(this.rand));
    }
    step(dt, skip = false) {
      const t = (this.t += dt),
        exit = this.mode !== this.target;
      let r = 0,
        wave = 0,
        ready = false;
      if (this.mode === "working") {
        for (let a of this.arms) a.step(dt, exit);
        ready = exit && this.arms.every((a) => !a.action && !a.r);
      } else if (this.mode === "loading") {
        wave = smooth(t / 0.65);
        if (exit && !this.stop) this.stop = { t };
        if (this.stop) {
          const u = cl((t - this.stop.t) / 0.48);
          wave *= 1 - smooth(u);
          ready = u === 1;
        }
      } else {
        if (exit && !this.stop) this.stop = { t };
        r =
          2.3 *
          (1 - c((2 * pi * t) / 3.6)) *
          (this.stop ? 1 - smooth((t - this.stop.t) / 0.28) : 1);
        ready = this.stop && t - this.stop.t >= 0.28;
      }
      if (skip) {
        if (ready) this.enter(this.target);
        return;
      }
      let result = this.arms.map((a, i) => {
        const rot = (i * 2 * pi) / 3,
          turn = a.turn;
        const d =
          this.mode === "loading"
            ? shape(
                62.5 + 5.6 * wave * s((2 * pi * t) / 2.1 + (i * 2 * pi) / 3),
              )
            : project(this.mesh, turn, this.perspective);
        return {
          rot,
          d,
          r: a.r + r,
          spin: a.spin,
          turn,
        };
      });
      if (ready) this.enter(this.target);
      return result;
    }
    bind(svg) {
      svg.setAttribute("viewBox", "-156 -156 312 312");
      const paths = this.arms.map(() =>
        document.createElementNS("http://www.w3.org/2000/svg", "path"),
      );
      svg.replaceChildren(...paths);
      return (dt) =>
        this.step(dt).forEach(({ rot, d, r, spin }, i) => {
          paths[i].setAttribute("d", d);
          paths[i].setAttribute(
            "transform",
            "rotate(" +
              (rot * 180) / pi +
              ") translate(0 " +
              -r +
              ") rotate(" +
              (spin * 180) / pi +
              " 0 -62.5)",
          );
        });
    }
  }
  globalThis.PerchMotion = PerchMotion;
})();
