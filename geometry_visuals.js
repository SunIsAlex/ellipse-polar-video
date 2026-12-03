/**
 * Deterministic 3x-Supersampled Geometry Visual Engine
 * Renders analytic conics, tangents, secants, similar triangles, harmonic pencils,
 * affine morphs, and synchronous DOM MathJax SVG overlays (.canvas-tex-overlay).
 * Zero ctx.fillText calls for math variables or labels.
 */
(function () {
  const C = {
    bg: "#05070C",
    grid: "rgba(124, 200, 255, 0.055)",
    axis: "rgba(142, 149, 165, 0.35)",
    ivory: "#F4EFE6",
    muted: "#8E95A5",
    amber: "#E8B866",
    amberSoft: "rgba(232, 184, 102, 0.16)",
    cyan: "#7CC8FF",
    cyanSoft: "rgba(124, 200, 255, 0.15)",
    crimson: "#E05252",
    emerald: "#6EE7B7",
    emeraldSoft: "rgba(110, 231, 183, 0.15)",
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutCubic(t) {
    const u = clamp(t, 0, 1);
    return 1 - Math.pow(1 - u, 3);
  }

  function diagSvg(key) {
    const dict = window.__DIAG_SVGS__ || {};
    return dict[key] || "";
  }

  function setupCanvas(canvas, logicalW, logicalH, dpr) {
    const targetW = Math.round(logicalW * dpr);
    const targetH = Math.round(logicalH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalW, logicalH);
    return ctx;
  }

  function makeMapper(logicalW, logicalH, cx, cy, scale) {
    return {
      toPx(p) {
        return [cx + p[0] * scale, cy - p[1] * scale];
      },
      scale,
      cx,
      cy,
      w: logicalW,
      h: logicalH,
    };
  }

  function drawGridAndAxes(ctx, map, items, showAxes = true) {
    const { w, h, cx, cy, scale } = map;
    ctx.save();
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    const step = scale;
    for (let x = cx % step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = cy % step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    if (showAxes) {
      ctx.strokeStyle = C.axis;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(18, cy);
      ctx.lineTo(w - 22, cy);
      ctx.moveTo(cx, h - 18);
      ctx.lineTo(cx, 22);
      ctx.stroke();

      // Axis arrowheads
      ctx.fillStyle = C.axis;
      ctx.beginPath();
      ctx.moveTo(w - 16, cy);
      ctx.lineTo(w - 24, cy - 3.5);
      ctx.lineTo(w - 24, cy + 3.5);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx - 3.5, 24);
      ctx.lineTo(cx + 3.5, 24);
      ctx.closePath();
      ctx.fill();

      pushLabel(items, w, h, w - 26, cy + 16, "ax_x", C.muted, "15px", false);
      pushLabel(items, w, h, cx + 14, 24, "ax_y", C.muted, "15px", false);
      pushLabel(items, w, h, cx - 12, cy + 15, "pt_O", C.muted, "14px", false);
    }
    ctx.restore();
  }

  function pushLabel(items, w, h, x, y, svgKey, color = C.ivory, fontSize = "17px", halo = true) {
    const html = diagSvg(svgKey);
    if (!html) return;
    const cx = clamp(x, 22, w - 42);
    const cy = clamp(y, 44, h - 38);
    const cls = halo ? "ov-item ov-label" : "ov-item ov-bare";
    items.push(
      `<div class="${cls}" style="left:${((cx / w) * 100).toFixed(2)}%;top:${((cy / h) * 100).toFixed(2)}%;color:${color};font-size:${fontSize};transform:translate(-50%,-50%)">${html}</div>`
    );
  }

  function pushBadge(items, svgKey, color = C.cyan) {
    const html = diagSvg(svgKey);
    if (!html) return;
    items.push(
      `<div class="ov-badge" style="color:${color};border-color:${color}44">${html}</div>`
    );
  }

  function pushChip(items, svgKey, color = C.amber, idx = 0) {
    const html = diagSvg(svgKey);
    if (!html) return;
    items.push(
      `<div class="ov-chip" style="color:${color};border-color:${color}44;order:${idx}">${html}</div>`
    );
  }

  function drawLineSeg(ctx, map, p1, p2, color, width = 2, dash = [], alpha = 1, glow = false) {
    const [x1, y1] = map.toPx(p1);
    const [x2, y2] = map.toPx(p2);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.lineCap = "round";
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawExtendedLine(ctx, map, p1, p2, extA, extB, color, width = 1.6, dash = [], alpha = 0.85, glow = false) {
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const q1 = [p1[0] - ux * extA, p1[1] - uy * extA];
    const q2 = [p2[0] + ux * extB, p2[1] + uy * extB];
    drawLineSeg(ctx, map, q1, q2, color, width, dash, alpha, glow);
  }

  function drawPoint(ctx, map, p, color, r = 4.5, alpha = 1, glow = true) {
    const [x, y] = map.toPx(p);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawMidpointTicks(ctx, map, M, K, Q, color, alpha = 1) {
    const [mx, my] = map.toPx(M);
    const [kx, ky] = map.toPx(K);
    const [qx, qy] = map.toPx(Q);
    const vx = qx - mx;
    const vy = qy - my;
    const len = Math.hypot(vx, vy) || 1;
    const nx = -vy / len;
    const ny = vx / len;
    const tx = vx / len;
    const ty = vy / len;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    const pairs = [
      [(mx + kx) * 0.5, (my + ky) * 0.5],
      [(kx + qx) * 0.5, (ky + qy) * 0.5],
    ];
    for (const [cx, cy] of pairs) {
      for (const offset of [-2.5, 2.5]) {
        ctx.beginPath();
        ctx.moveTo(cx + tx * offset - nx * 5, cy + ty * offset - ny * 5);
        ctx.lineTo(cx + tx * offset + nx * 5, cy + ty * offset + ny * 5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawFilledPoly(ctx, map, pts, fillStyle, strokeStyle = null, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = map.toPx(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Exact analytic solver for x^2/a^2 + y^2/b^2 = 1
  function solveEllipseGeometry(a, b, P, secantFrac, stretchY = 1.0) {
    const u = P[0] / a;
    const v = P[1] / b;
    const r = Math.hypot(u, v);
    const phi = Math.atan2(v, u);
    const delta = Math.acos(1.0 / r);
    const A = [a * Math.cos(phi + delta), b * Math.sin(phi + delta)];
    const B = [a * Math.cos(phi - delta), b * Math.sin(phi - delta)];

    let angA = (Math.atan2(A[1] - P[1], A[0] - P[0]) * 180) / Math.PI;
    let angB = (Math.atan2(B[1] - P[1], B[0] - P[0]) * 180) / Math.PI;
    if (angA < 0) angA += 360;
    if (angB < 0) angB += 360;
    const ang = ((angA + secantFrac * (angB - angA)) * Math.PI) / 180;
    const d = [Math.cos(ang), Math.sin(ang)];

    const qa = (d[0] / a) ** 2 + (d[1] / b) ** 2;
    const qb = 2 * ((P[0] * d[0]) / a ** 2 + (P[1] * d[1]) / b ** 2);
    const qc = (P[0] / a) ** 2 + (P[1] / b) ** 2 - 1;
    const disc = Math.max(0, qb * qb - 4 * qa * qc);

    const tM = (-qb - Math.sqrt(disc)) / (2 * qa);
    const tN = (-qb + Math.sqrt(disc)) / (2 * qa);
    const tR = -qc / (qb / 2);

    const M = [P[0] + tM * d[0], P[1] + tM * d[1]];
    const N = [P[0] + tN * d[0], P[1] + tN * d[1]];
    const R = [P[0] + tR * d[0], P[1] + tR * d[1]];

    const vec = [A[0] - P[0], A[1] - P[1]];
    const denom = (vec[0] * P[0]) / a ** 2 + (vec[1] * P[1]) / b ** 2;
    const num = 1 - ((M[0] * P[0]) / a ** 2 + (M[1] * P[1]) / b ** 2);
    const sK = num / denom;
    const K = [M[0] + sK * vec[0], M[1] + sK * vec[1]];
    const Q = [2 * K[0] - M[0], 2 * K[1] - M[1]];

    const tf = (pt) => [pt[0], pt[1] * stretchY];
    return {
      P: tf(P),
      A: tf(A),
      B: tf(B),
      M: tf(M),
      N: tf(N),
      R: tf(R),
      K: tf(K),
      Q: tf(Q),
      tM,
      tR,
      tN,
      a,
      b: b * stretchY,
    };
  }

  // Exact analytic solver for Parabola y^2 = 4x
  function solveParabolaGeometry(P, slope) {
    const discT = 4 * P[1] ** 2 - 16 * P[0];
    const yA = (2 * P[1] + Math.sqrt(discT)) / 2;
    const yB = (2 * P[1] - Math.sqrt(discT)) / 2;
    const A = [yA ** 2 / 4, yA];
    const B = [yB ** 2 / 4, yB];
    const qa = slope * slope;
    const qb = 2 * P[1] * slope - 4;
    const qc = P[1] * P[1] - 4 * P[0];
    const disc = Math.max(0, qb * qb - 4 * qa * qc);
    const tM = (-qb - Math.sqrt(disc)) / (2 * qa);
    const tN = (-qb + Math.sqrt(disc)) / (2 * qa);
    const M = [P[0] + tM, P[1] + slope * tM];
    const N = [P[0] + tN, P[1] + slope * tN];
    // Polar: 2x - y0*y + 2*x0 = 0
    const tR = -(2 * P[0] - P[1] * P[1] + 2 * P[0]) / (2 - P[1] * slope);
    const R = [P[0] + tR, P[1] + slope * tR];
    const vec = [A[0] - P[0], A[1] - P[1]];
    const sK = -(2 * M[0] - P[1] * M[1] + 2 * P[0]) / (2 * vec[0] - P[1] * vec[1]);
    const K = [M[0] + sK * vec[0], M[1] + sK * vec[1]];
    const Q = [2 * K[0] - M[0], 2 * K[1] - M[1]];
    return { P, A, B, M, N, R, K, Q };
  }

  // Exact analytic solver for Hyperbola x^2/a^2 - y^2/b^2 = 1
  function solveHyperbolaGeometry(a, b, P, angDeg) {
    const k0 = (a * a) / P[0];
    const k1 = (a * a * P[1]) / (P[0] * b * b);
    const Aq = (k1 / a) ** 2 - 1 / (b * b);
    const Bq = (2 * k0 * k1) / (a * a);
    const Cq = (k0 / a) ** 2 - 1;
    const disc = Math.sqrt(Math.max(0, Bq * Bq - 4 * Aq * Cq));
    const y1 = (-Bq + disc) / (2 * Aq);
    const y2 = (-Bq - disc) / (2 * Aq);
    const A = [k0 + k1 * y1, y1];
    const B = [k0 + k1 * y2, y2];
    const ang = (angDeg * Math.PI) / 180;
    const d = [Math.cos(ang), Math.sin(ang)];
    const qa = (d[0] / a) ** 2 - (d[1] / b) ** 2;
    const qb = 2 * ((P[0] * d[0]) / (a * a) - (P[1] * d[1]) / (b * b));
    const qc = (P[0] / a) ** 2 - (P[1] / b) ** 2 - 1;
    const dd = Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc));
    const ts = [(-qb - dd) / (2 * qa), (-qb + dd) / (2 * qa)].sort((u, v) => v - u);
    const M = [P[0] + ts[0] * d[0], P[1] + ts[0] * d[1]];
    const N = [P[0] + ts[1] * d[0], P[1] + ts[1] * d[1]];
    const tR = (1 - ((P[0] / a) ** 2 - (P[1] / b) ** 2)) / ((P[0] * d[0]) / (a * a) - (P[1] * d[1]) / (b * b));
    const R = [P[0] + tR * d[0], P[1] + tR * d[1]];
    const vec = [A[0] - P[0], A[1] - P[1]];
    const sK =
      (1 - ((M[0] * P[0]) / (a * a) - (M[1] * P[1]) / (b * b))) /
      ((vec[0] * P[0]) / (a * a) - (vec[1] * P[1]) / (b * b));
    const K = [M[0] + sK * vec[0], M[1] + sK * vec[1]];
    const Q = [2 * K[0] - M[0], 2 * K[1] - M[1]];
    return { P, A, B, M, N, R, K, Q, a, b };
  }

  function drawEllipseCurve(ctx, map, a, b, progress = 1, color = C.ivory, width = 2.4) {
    const steps = 180;
    const maxStep = Math.floor(steps * clamp(progress, 0, 1));
    if (maxStep < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.shadowColor = "rgba(244, 239, 230, 0.22)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let i = 0; i <= maxStep; i++) {
      const th = (i / steps) * Math.PI * 2;
      const [px, py] = map.toPx([a * Math.cos(th), b * Math.sin(th)]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawParabolaCurve(ctx, map, yMax = 4.6, color = C.ivory, width = 2.4) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    const steps = 120;
    for (let i = 0; i <= steps; i++) {
      const y = lerp(-yMax, yMax, i / steps);
      const x = (y * y) / 4;
      const [px, py] = map.toPx([x, y]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawHyperbolaCurve(ctx, map, a, b, uMax = 1.65, color = C.ivory, width = 2.4) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    const steps = 100;
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = lerp(-uMax, uMax, i / steps);
        const x = sign * a * Math.cosh(u);
        const y = b * Math.sinh(u);
        const [px, py] = map.toPx([x, y]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function labelStandardPoints(items, map, g, opts = {}) {
    const {
      showR = true,
      showK = true,
      showQ = true,
      qKey = "pt_Q",
      pKey = "pt_P",
      fontSize = "16px",
    } = opts;
    const { w, h } = map;
    const [px, py] = map.toPx(g.P);
    const [ax, ay] = map.toPx(g.A);
    const [bx, by] = map.toPx(g.B);
    const [mx, my] = map.toPx(g.M);
    const [nx, ny] = map.toPx(g.N);
    const [rx, ry] = map.toPx(g.R);
    const [kx, ky] = map.toPx(g.K);
    const [qx, qy] = map.toPx(g.Q);

    pushLabel(items, w, h, px + 18, py - 14, pKey, C.amber, fontSize);
    pushLabel(items, w, h, ax - 8, ay - 22, "pt_A", C.amber, fontSize);
    pushLabel(items, w, h, bx + 18, by + 18, "pt_B", C.amber, fontSize);
    pushLabel(items, w, h, mx + 14, my - 18, "pt_M", C.cyan, fontSize);
    pushLabel(items, w, h, nx - 18, ny + 18, "pt_N", C.cyan, fontSize);
    if (showR) pushLabel(items, w, h, rx + 18, ry + 16, "pt_R", C.crimson, fontSize);
    if (showK) pushLabel(items, w, h, kx + 14, ky - 20, "pt_K", C.emerald, fontSize);
    if (showQ) pushLabel(items, w, h, qx - 20, qy - 16, qKey, C.amber, fontSize);
  }

  function flushOverlay(overlayEl, items) {
    if (!overlayEl) return;
    const badges = items.filter((s) => s.includes("ov-badge"));
    const chips = items.filter((s) => s.includes("ov-chip"));
    const labels = items.filter((s) => !s.includes("ov-badge") && !s.includes("ov-chip"));
    overlayEl.innerHTML =
      labels.join("") +
      (badges.length ? `<div class="ov-badge-bar">${badges.join("")}</div>` : "") +
      (chips.length ? `<div class="ov-chip-bar">${chips.join("")}</div>` : "");
  }

  window.renderGeometryCanvas = function (canvas, overlayEl, mode, localP, globalT) {
    const items = [];
    if (mode === "hero" || mode === "closing") {
      const W = 1080;
      const H = 480;
      const ctx = setupCanvas(canvas, W, H, 2);
      const map = makeMapper(W, H, W * 0.44, H * 0.54, 88);
      drawGridAndAxes(ctx, map, items, true);

      const sweep = mode === "hero"
        ? 0.36 + 0.16 * Math.sin(clamp((localP - 0.38) / 0.62, 0, 1) * Math.PI * 1.4)
        : 0.34 + 0.14 * Math.sin(localP * Math.PI * 2);
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], sweep);

      const ellP = mode === "hero" ? smoothstep(0.0, 0.22, localP) : 1;
      const tanP = mode === "hero" ? smoothstep(0.15, 0.36, localP) : 1;
      const secP = mode === "hero" ? smoothstep(0.32, 0.52, localP) : 1;
      const parP = mode === "hero" ? smoothstep(0.50, 0.70, localP) : 1;
      const colP = mode === "hero" ? smoothstep(0.70, 0.92, localP) : 1;

      drawEllipseCurve(ctx, map, 3.2, 2.0, ellP, C.ivory, 2.6);

      if (tanP > 0.01) {
        const pA = [lerp(g.P[0], g.A[0], tanP), lerp(g.P[1], g.A[1], tanP)];
        const pB = [lerp(g.P[0], g.B[0], tanP), lerp(g.P[1], g.B[1], tanP)];
        drawLineSeg(ctx, map, g.P, pA, C.amber, 2.0, [], 0.9);
        drawLineSeg(ctx, map, g.P, pB, C.amber, 2.0, [], 0.9);
        drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.8, [6, 5], 0.8 * tanP);
        drawPoint(ctx, map, g.P, C.amber, 5.5, tanP);
        if (tanP > 0.6) {
          drawPoint(ctx, map, g.A, C.amber, 5, tanP);
          drawPoint(ctx, map, g.B, C.amber, 5, tanP);
        }
      }

      if (secP > 0.01) {
        const endN = [lerp(g.P[0], g.N[0], secP), lerp(g.P[1], g.N[1], secP)];
        drawLineSeg(ctx, map, g.P, endN, C.cyan, 2.1, [], 0.95);
        if (secP > 0.5) {
          drawPoint(ctx, map, g.M, C.cyan, 4.5, secP);
          drawPoint(ctx, map, g.N, C.cyan, 4.5, secP);
        }
      }

      if (parP > 0.01) {
        const endQ = [lerp(g.M[0], g.Q[0], parP), lerp(g.M[1], g.Q[1], parP)];
        drawLineSeg(ctx, map, g.M, endQ, C.emerald, 2.2, [], 0.95);
        if (parP > 0.6) {
          drawPoint(ctx, map, g.K, C.emerald, 4.5, parP);
          drawPoint(ctx, map, g.Q, C.amber, 5, parP);
          drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, parP);
        }
      }

      if (colP > 0.01) {
        const endA = [lerp(g.N[0], g.A[0], colP), lerp(g.N[1], g.A[1], colP)];
        drawLineSeg(ctx, map, g.N, endA, C.amber, 2.8, [], 0.98, true);
        if (mode === "closing") {
          // Draw faint harmonic pencil rays from A
          drawExtendedLine(ctx, map, g.A, g.P, 0.3, 0.5, C.amber, 1.2, [4, 4], 0.35);
          drawExtendedLine(ctx, map, g.A, g.M, 0.3, 0.8, C.cyan, 1.2, [4, 4], 0.35);
          drawExtendedLine(ctx, map, g.A, g.B, 0.3, 0.5, C.cyan, 1.2, [4, 4], 0.35);
        }
      }

      if (tanP > 0.5) {
        labelStandardPoints(items, map, g, {
          showR: false,
          showK: parP > 0.6,
          showQ: parP > 0.6,
          fontSize: "16px",
        });
      }
      pushBadge(items, mode === "hero" ? "ell_eq" : "chip_pencil", C.cyan);
      if (parP > 0.5) pushChip(items, "chip_par", C.emerald, 0);
      if (parP > 0.7) pushChip(items, "chip_mid", C.emerald, 1);
      if (colP > 0.7) pushChip(items, "chip_col", C.amber, 2);

      flushOverlay(overlayEl, items);
      return;
    }

    // Split / Exercise Canvas: 608 x 496 logical coords at dpr = 3 (1824 x 1488 backing store)
    const W = 608;
    const H = 496;
    const ctx = setupCanvas(canvas, W, H, 3);

    if (mode === "problem_setup") {
      const map = makeMapper(W, H, W * 0.43, H * 0.55, 62);
      drawGridAndAxes(ctx, map, items, true);
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], 0.38);
      drawEllipseCurve(ctx, map, 3.2, 2.0, 1, C.ivory, 2.2);
      drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8, [], 0.9);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8, [], 0.9);
      drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.8, [5, 4], 0.85);
      drawLineSeg(ctx, map, g.P, g.N, C.cyan, 1.8, [], 0.9);

      const qReveal = smoothstep(0.35, 0.85, localP);
      drawExtendedLine(ctx, map, g.M, g.Q, 0.4, 0.6, C.emerald, 1.8, [5, 4], 0.75 * Math.max(0.35, qReveal));
      if (qReveal > 0.1) {
        const endQ = [lerp(g.A[0], g.Q[0], qReveal), lerp(g.A[1], g.Q[1], qReveal)];
        drawLineSeg(ctx, map, g.A, g.N, C.amber, 2.1, [6, 4], 0.85 * qReveal);
        drawPoint(ctx, map, g.Q, C.amber, 4.8, qReveal);
        drawPoint(ctx, map, g.K, C.emerald, 4.5, qReveal);
        drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, qReveal);
        void endQ;
      }

      drawPoint(ctx, map, g.P, C.amber, 5);
      drawPoint(ctx, map, g.A, C.amber, 4.5);
      drawPoint(ctx, map, g.B, C.amber, 4.5);
      drawPoint(ctx, map, g.M, C.cyan, 4.2);
      drawPoint(ctx, map, g.N, C.cyan, 4.2);
      drawPoint(ctx, map, g.R, C.crimson, 4.5);

      labelStandardPoints(items, map, g, {
        showR: true,
        showK: qReveal > 0.25,
        showQ: qReveal > 0.25,
        qKey: "pt_Qp",
      });
      pushBadge(items, "ell_eq", C.cyan);
      pushChip(items, "chip_par", C.emerald, 0);
      pushChip(items, "chip_mid", C.amber, 1);
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "sim_reduction") {
      const map = makeMapper(W, H, W * 0.43, H * 0.55, 62);
      drawGridAndAxes(ctx, map, items, true);
      const sweep = 0.36 + 0.10 * Math.sin(localP * Math.PI * 1.6);
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], sweep);

      // Progressive two-stage similar-triangle highlight
      const sim1Alpha = 0.25 + 0.50 * smoothstep(0.02, 0.32, localP);
      const sim2Alpha = 0.10 + 0.65 * smoothstep(0.32, 0.66, localP);
      const midAlpha = smoothstep(0.62, 0.88, localP);

      drawFilledPoly(ctx, map, [g.R, g.A, g.P], C.cyanSoft, C.cyan, sim1Alpha * 0.65);
      drawFilledPoly(ctx, map, [g.R, g.K, g.M], "rgba(124,200,255,0.28)", C.cyan, sim1Alpha);
      drawFilledPoly(ctx, map, [g.N, g.P, g.A], C.amberSoft, C.amber, sim2Alpha * 0.55);
      drawFilledPoly(ctx, map, [g.N, g.M, g.Q], "rgba(232,184,102,0.28)", C.amber, sim2Alpha);

      drawEllipseCurve(ctx, map, 3.2, 2.0, 1, C.ivory, 2.0);
      drawLineSeg(ctx, map, g.P, g.A, C.amber, 2.1);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.4, [], 0.5);
      drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.7, [5, 4], 0.75);
      drawLineSeg(ctx, map, g.P, g.N, C.cyan, 2.1);
      drawLineSeg(ctx, map, g.M, g.Q, C.emerald, 2.3);
      drawLineSeg(ctx, map, g.N, g.A, C.amber, 2.1);
      drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, 0.45 + 0.55 * midAlpha);

      drawPoint(ctx, map, g.P, C.amber, 5);
      drawPoint(ctx, map, g.A, C.amber, 4.5);
      drawPoint(ctx, map, g.B, C.amber, 4);
      drawPoint(ctx, map, g.M, C.cyan, 4.3);
      drawPoint(ctx, map, g.N, C.cyan, 4.3);
      drawPoint(ctx, map, g.R, C.crimson, 4.6);
      drawPoint(ctx, map, g.K, C.emerald, 4.8, 1, midAlpha > 0.3);
      drawPoint(ctx, map, g.Q, C.amber, 4.8);

      labelStandardPoints(items, map, g, { qKey: "pt_Qp" });
      pushBadge(items, "chip_harm", C.amber);
      pushChip(items, "chip_sim1", C.cyan, 0);
      pushChip(items, "chip_sim2", C.amber, 1);
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "chord_of_contact") {
      const map = makeMapper(W, H, W * 0.43, H * 0.55, 62);
      drawGridAndAxes(ctx, map, items, true);
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], 0.42);
      drawEllipseCurve(ctx, map, 3.2, 2.0, 1, C.ivory, 2.2);

      // Tangents & glowing polar AB
      drawLineSeg(ctx, map, g.P, g.A, C.amber, 2.0);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 2.0);
      const polarGlow = smoothstep(0.1, 0.55, localP);
      drawExtendedLine(ctx, map, g.A, g.B, 0.9, 0.9, C.amber, 2.4, [], 0.35 + 0.65 * polarGlow, polarGlow > 0.3);

      // Parametric secant PMN
      const secProg = smoothstep(0.4, 0.85, localP);
      if (secProg > 0.02) {
        const endN = [lerp(g.P[0], g.N[0], secProg), lerp(g.P[1], g.N[1], secProg)];
        drawLineSeg(ctx, map, g.P, endN, C.cyan, 2.2, [], 0.95);
        if (secProg > 0.45) {
          drawPoint(ctx, map, g.M, C.cyan, 4.5, secProg);
          drawPoint(ctx, map, g.R, C.crimson, 4.8, secProg);
          drawPoint(ctx, map, g.N, C.cyan, 4.5, secProg);
        }
      }

      drawPoint(ctx, map, g.P, C.amber, 5.2);
      drawPoint(ctx, map, g.A, C.amber, 4.8);
      drawPoint(ctx, map, g.B, C.amber, 4.8);

      labelStandardPoints(items, map, g, {
        showR: secProg > 0.5,
        showK: false,
        showQ: false,
        pKey: "pt_P_coord",
      });
      pushBadge(items, "chip_polar", C.amber);
      pushChip(items, "chip_harm", C.cyan, 0);
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "pole_polar_harmonic") {
      const map = makeMapper(W, H, W * 0.43, H * 0.55, 62);
      drawGridAndAxes(ctx, map, items, true);
      const sweep = 0.28 + 0.32 * (0.5 + 0.5 * Math.sin(localP * Math.PI * 2 - 0.6));
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], sweep);

      drawEllipseCurve(ctx, map, 3.2, 2.0, 1, C.ivory, 2.1);
      drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8, [], 0.85);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8, [], 0.85);
      drawExtendedLine(ctx, map, g.A, g.B, 0.8, 0.8, C.cyan, 2.2, [], 0.9, true);
      drawLineSeg(ctx, map, g.P, g.N, C.ivory, 2.0, [], 0.9);

      // Harmonic pencil rays from A
      const rayAlpha = smoothstep(0.35, 0.85, localP);
      if (rayAlpha > 0.02) {
        drawExtendedLine(ctx, map, g.A, g.M, 0.2, 1.0, C.cyan, 1.3, [4, 4], 0.45 * rayAlpha);
        drawExtendedLine(ctx, map, g.A, g.N, 0.2, 0.5, C.amber, 1.5, [4, 4], 0.6 * rayAlpha);
      }

      drawPoint(ctx, map, g.P, C.amber, 5.5, 1, true);
      drawPoint(ctx, map, g.A, C.amber, 4.8);
      drawPoint(ctx, map, g.B, C.amber, 4.8);
      drawPoint(ctx, map, g.M, C.cyan, 4.8);
      drawPoint(ctx, map, g.R, C.crimson, 5.0);
      drawPoint(ctx, map, g.N, C.cyan, 4.8);

      labelStandardPoints(items, map, g, { showR: true, showK: false, showQ: false });
      pushBadge(items, "chip_cr", C.amber);
      pushChip(items, "chip_pencil", C.cyan, 0);
      pushChip(items, "chip_harm", C.emerald, 1);
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "projective_kill") {
      const map = makeMapper(W, H, W * 0.40, H * 0.55, 60);
      drawGridAndAxes(ctx, map, items, true);
      const sweep = 0.38 + 0.08 * Math.sin(localP * Math.PI * 1.4);
      const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], sweep);

      drawEllipseCurve(ctx, map, 3.2, 2.0, 1, C.ivory, 1.9);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.3, [], 0.45);
      drawLineSeg(ctx, map, g.P, g.N, C.muted, 1.5, [4, 4], 0.55);

      // 4 Harmonic Pencil Rays radiating from A: AP, AB, AM, AN
      const rayP = smoothstep(0.02, 0.32, localP);
      drawExtendedLine(ctx, map, g.A, g.P, 0.4, 1.4, C.amber, 2.2, [], 0.95, true);
      drawExtendedLine(ctx, map, g.A, g.B, 0.4, 0.7, C.cyan, 2.0, [], 0.4 + 0.55 * rayP);
      drawExtendedLine(ctx, map, g.A, g.M, 0.4, 1.0, C.cyan, 2.0, [], 0.4 + 0.55 * rayP);
      drawExtendedLine(ctx, map, g.A, g.N, 0.4, 0.6, C.amber, 2.2, [], 0.4 + 0.6 * rayP, true);

      // Parallel transversal l || AP heading right toward infinity
      const cutP = smoothstep(0.28, 0.68, localP);
      if (cutP > 0.02) {
        drawExtendedLine(ctx, map, g.Q, g.M, 0.5, 3.1 * cutP, C.emerald, 2.4, [], 0.95, true);
        // Directional arrow on l and AP pointing to infinity
        const dVec = [g.P[0] - g.A[0], g.P[1] - g.A[1]];
        const dLen = Math.hypot(dVec[0], dVec[1]) || 1;
        const ux = dVec[0] / dLen;
        const uy = dVec[1] / dLen;
        const tipAP = [g.P[0] + ux * 1.15, g.P[1] + uy * 1.15];
        const tipL = [g.M[0] + ux * 2.85 * cutP, g.M[1] + uy * 2.85 * cutP];
        for (const [pt, col] of [[tipAP, C.amber], [tipL, C.emerald]]) {
          const [tx, ty] = map.toPx(pt);
          ctx.save();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.moveTo(tx + 7, ty);
          ctx.lineTo(tx - 5, ty - 4.5);
          ctx.lineTo(tx - 5, ty + 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        const [ix, iy] = map.toPx([tipL[0] + 0.25, (tipAP[1] + tipL[1]) * 0.5]);
        pushLabel(items, map.w, map.h, ix, iy, "pt_inf", C.cyan, "20px");
      }

      const midP = smoothstep(0.58, 0.88, localP);
      if (midP > 0.05) {
        drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, midP);
      }

      drawPoint(ctx, map, g.P, C.amber, 5);
      drawPoint(ctx, map, g.A, C.amber, 5.5, 1, true);
      drawPoint(ctx, map, g.B, C.amber, 4.2);
      drawPoint(ctx, map, g.M, C.cyan, 4.5);
      drawPoint(ctx, map, g.R, C.crimson, 4.4);
      drawPoint(ctx, map, g.N, C.cyan, 4.5);
      drawPoint(ctx, map, g.K, C.emerald, 5.0, Math.max(0.4, cutP), true);
      drawPoint(ctx, map, g.Q, C.amber, 5.0, Math.max(0.4, cutP), true);

      labelStandardPoints(items, map, g, { qKey: "pt_Qp" });
      pushBadge(items, "chip_inf", C.emerald);
      pushChip(items, "chip_pencil", C.amber, 0);
      pushChip(items, "chip_inf_dir", C.cyan, 1);
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "affine_and_conics") {
      if (localP < 0.48) {
        // Affine stretch: ellipse (a=3.2, b=2.0) -> circle (R=3.2)
        const sp = smoothstep(0.06, 0.40, localP);
        const sY = lerp(1.0, 1.6, sp);
        const map = makeMapper(W, H, W * 0.43, H * 0.54, lerp(58, 44, sp));
        drawGridAndAxes(ctx, map, items, true);
        const g = solveEllipseGeometry(3.2, 2.0, [4.8, 1.8], 0.40, sY);
        drawEllipseCurve(ctx, map, 3.2, 2.0 * sY, 1, C.cyan, 2.4);
        drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8);
        drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8);
        drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.6, [5, 4]);
        drawLineSeg(ctx, map, g.P, g.N, C.ivory, 1.8);
        drawLineSeg(ctx, map, g.M, g.Q, C.emerald, 2.0);
        drawLineSeg(ctx, map, g.N, g.A, C.amber, 2.2);
        drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, 1);

        drawPoint(ctx, map, g.P, C.amber, 5);
        drawPoint(ctx, map, g.A, C.amber, 4.5);
        drawPoint(ctx, map, g.B, C.amber, 4.5);
        drawPoint(ctx, map, g.M, C.cyan, 4.2);
        drawPoint(ctx, map, g.N, C.cyan, 4.2);
        drawPoint(ctx, map, g.K, C.emerald, 4.2);
        drawPoint(ctx, map, g.Q, C.amber, 4.5);

        labelStandardPoints(items, map, g, { showR: false });
        pushBadge(items, sp > 0.65 ? "circ_eq" : "ell_eq", C.cyan);
        pushChip(items, "chip_affine", C.amber, 0);
        pushChip(items, "chip_col", C.emerald, 1);
      } else if (localP < 0.74) {
        // Parabola y^2 = 4x
        const subP = clamp((localP - 0.48) / 0.26, 0, 1);
        const map = makeMapper(W, H, W * 0.25, H * 0.50, 50);
        drawGridAndAxes(ctx, map, items, true);
        const slope = lerp(-0.78, -0.62, subP);
        const g = solveParabolaGeometry([-1.2, 0.2], slope);

        drawParabolaCurve(ctx, map, 4.8, C.ivory, 2.4);
        drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8);
        drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8);
        drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.6, [5, 4]);
        drawLineSeg(ctx, map, g.P, g.N, C.cyan, 1.9);
        drawLineSeg(ctx, map, g.M, g.Q, C.emerald, 2.1);
        drawLineSeg(ctx, map, g.N, g.A, C.amber, 2.2, [], 0.95, true);
        drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, 1);

        drawPoint(ctx, map, g.P, C.amber, 5);
        drawPoint(ctx, map, g.A, C.amber, 4.5);
        drawPoint(ctx, map, g.B, C.amber, 4.5);
        drawPoint(ctx, map, g.M, C.cyan, 4.2);
        drawPoint(ctx, map, g.N, C.cyan, 4.2);
        drawPoint(ctx, map, g.K, C.emerald, 4.2);
        drawPoint(ctx, map, g.Q, C.amber, 4.5);

        labelStandardPoints(items, map, g, { showR: false });
        pushBadge(items, "par_eq", C.amber);
        pushChip(items, "chip_cr", C.cyan, 0);
        pushChip(items, "chip_col", C.emerald, 1);
      } else {
        // Hyperbola x^2/1.5^2 - y^2/1.2^2 = 1
        const subP = clamp((localP - 0.74) / 0.26, 0, 1);
        const map = makeMapper(W, H, W * 0.46, H * 0.50, 74);
        drawGridAndAxes(ctx, map, items, true);
        const g = solveHyperbolaGeometry(1.5, 1.2, [0.95, 0.15], lerp(193, 206, subP));

        drawHyperbolaCurve(ctx, map, 1.5, 1.2, 1.6, C.ivory, 2.3);
        drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8);
        drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8);
        drawLineSeg(ctx, map, g.A, g.B, C.cyan, 1.6, [5, 4]);
        drawLineSeg(ctx, map, g.N, g.M, C.cyan, 1.9);
        drawLineSeg(ctx, map, g.M, g.Q, C.emerald, 2.1);
        drawLineSeg(ctx, map, g.N, g.A, C.amber, 2.2, [], 0.95, true);
        drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, 1);

        drawPoint(ctx, map, g.P, C.amber, 5);
        drawPoint(ctx, map, g.A, C.amber, 4.5);
        drawPoint(ctx, map, g.B, C.amber, 4.5);
        drawPoint(ctx, map, g.M, C.cyan, 4.2);
        drawPoint(ctx, map, g.N, C.cyan, 4.2);
        drawPoint(ctx, map, g.K, C.emerald, 4.2);
        drawPoint(ctx, map, g.Q, C.amber, 4.5);

        labelStandardPoints(items, map, g, { showR: false });
        pushBadge(items, "hyp_eq", C.amber);
        pushChip(items, "chip_cr", C.cyan, 0);
        pushChip(items, "chip_col", C.emerald, 1);
      }
      flushOverlay(overlayEl, items);
      return;
    }

    if (mode === "practice_exercise") {
      // x^2/4 + y^2/3 = 1 (a=2, b=sqrt(3)), P(4, 0), A(1, 1.5), B(1, -1.5), AB: x = 1
      const map = makeMapper(W, H, W * 0.39, H * 0.50, 72);
      drawGridAndAxes(ctx, map, items, true);
      const a = 2.0;
      const b = Math.sqrt(3);
      const sweep = 0.26 + 0.48 * (0.5 - 0.5 * Math.cos(localP * Math.PI * 2));
      const g = solveEllipseGeometry(a, b, [4.0, 0.0], sweep);

      drawEllipseCurve(ctx, map, a, b, 1, C.ivory, 2.2);
      drawLineSeg(ctx, map, g.P, g.A, C.amber, 1.8);
      drawLineSeg(ctx, map, g.P, g.B, C.amber, 1.8);

      // Fixed polar x = 1
      const showAns = localP >= 0.65;
      drawExtendedLine(
        ctx,
        map,
        g.A,
        g.B,
        0.9,
        0.9,
        showAns ? C.emerald : C.cyan,
        showAns ? 2.6 : 1.8,
        showAns ? [] : [5, 4],
        0.9,
        showAns
      );

      drawLineSeg(ctx, map, g.P, g.N, C.cyan, 1.8);
      drawLineSeg(ctx, map, g.M, g.Q, C.emerald, 2.0);
      drawLineSeg(ctx, map, g.N, g.A, C.amber, 1.8, [4, 4], 0.85);
      drawMidpointTicks(ctx, map, g.M, g.K, g.Q, C.emerald, 1);

      drawPoint(ctx, map, g.P, C.amber, 5.2);
      drawPoint(ctx, map, g.A, C.amber, 4.5);
      drawPoint(ctx, map, g.B, C.amber, 4.5);
      drawPoint(ctx, map, g.M, C.cyan, 4.2);
      drawPoint(ctx, map, g.N, C.cyan, 4.2);
      drawPoint(ctx, map, g.K, C.emerald, 5.2, 1, true);
      drawPoint(ctx, map, g.Q, C.amber, 4.5);

      const { w, h } = map;
      const [px, py] = map.toPx(g.P);
      const [ax, ay] = map.toPx(g.A);
      const [bx, by] = map.toPx(g.B);
      const [mx, my] = map.toPx(g.M);
      const [nx, ny] = map.toPx(g.N);
      const [kx, ky] = map.toPx(g.K);
      const [qx, qy] = map.toPx(g.Q);

      pushLabel(items, w, h, px - 4, py - 24, "chip_ex_P", C.amber, "15px");
      pushLabel(items, w, h, ax - 18, ay - 22, "pt_A", C.amber, "16px");
      pushLabel(items, w, h, bx - 18, by + 20, "pt_B", C.amber, "16px");
      pushLabel(items, w, h, mx + 12, my - 16, "pt_M", C.cyan, "15px");
      pushLabel(items, w, h, nx - 18, ny + 16, "pt_N", C.cyan, "15px");
      pushLabel(items, w, h, kx + 16, ky - 14, "pt_K", C.emerald, "16px");
      pushLabel(items, w, h, qx - 18, qy - 16, "pt_Q", C.amber, "16px");

      pushBadge(items, "ell_eq", C.cyan);
      if (localP >= 0.36) pushChip(items, "chip_ex_polar", showAns ? C.emerald : C.amber, 0);
      if (showAns) pushChip(items, "chip_mid", C.emerald, 1);
      flushOverlay(overlayEl, items);
    }
  };
})();
