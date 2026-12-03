#!/usr/bin/env node
/**
 * Offline Dual-Bank MathJax Pre-Renderer (TeX -> SVG, fontCache: "none")
 * Generates latex_svgs.js containing:
 *   - window.__LATEX_SVGS__ (display: true, primary foreground #F4EFE6, preserves \textcolor highlights)
 *   - window.__DIAG_SVGS__  (display: false, preserves currentColor for dynamic CSS inheritance)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

const tex = new TeX({ packages: AllPackages });
const svg = new SVG({ fontCache: "none" });
const html = mathjax.document("", { InputJax: tex, OutputJax: svg });

const TEXT_PRIMARY = "#F4EFE6";

const DISPLAY_SPECS = {
  // Hero & Act I/II split cards
  hero_prop: String.raw`MQ \parallel PA,\;\; K = AB \cap MQ \text{ 为中点} \;\Longrightarrow\; \textcolor{#E8B866}{N, Q, A \text{ 共线}}`,
  ellipse_std: String.raw`E:\; \frac{x^2}{a^2} + \frac{y^2}{b^2} = 1 \quad (a > b > 0),\qquad P(x_0, y_0)\text{ 在椭圆外}`,
  reverse_goal: String.raw`\text{构造 } Q' = AN \cap \ell_{M\parallel PA},\quad \text{只需证 } \textcolor{#E8B866}{\overrightarrow{MQ'} = 2\overrightarrow{MK}}`,
  harmonic_target: String.raw`\textcolor{#E8B866}{\frac{2}{t_R}} = \textcolor{#7CC8FF}{\frac{1}{t_M} + \frac{1}{t_N}}`,

  // Blackboard #1 (Geometric reduction -> Harmonic mean)
  bb1_1: String.raw`\text{设 } R = MN \cap AB,\quad Q' = AN \cap \ell_{M \parallel PA}`,
  bb1_2: String.raw`\text{令 } X(t) = P + t\vec{d} \quad (t_P = 0,\; \text{交点对应 } t_M, t_R, t_N)`,
  bb1_3: String.raw`\triangle RKM \sim \triangle RAP \implies \overrightarrow{MK} = \frac{t_R - t_M}{t_R}\overrightarrow{PA} = \left(1 - \frac{t_M}{t_R}\right)\overrightarrow{PA}`,
  bb1_4: String.raw`\triangle NMQ' \sim \triangle NPA \implies \overrightarrow{MQ'} = \frac{t_N - t_M}{t_N}\overrightarrow{PA} = \left(1 - \frac{t_M}{t_N}\right)\overrightarrow{PA}`,
  bb1_5: String.raw`K \text{ 为 } MQ' \text{ 中点} \iff \overrightarrow{MQ'} = 2\overrightarrow{MK} \iff 1 - \frac{t_M}{t_N} = 2\left(1 - \frac{t_M}{t_R}\right)`,
  bb1_6: String.raw`\text{整理得等价核心目标：}\quad \textcolor{#E8B866}{\frac{2}{t_R}} = \textcolor{#7CC8FF}{\frac{1}{t_M} + \frac{1}{t_N}}`,

  // Intuition & Chord of contact split cards
  sim_step1: String.raw`\overrightarrow{MK} = \frac{t_R - t_M}{t_R}\overrightarrow{PA} = \left(1 - \frac{t_M}{t_R}\right)\overrightarrow{PA}`,
  sim_step2: String.raw`\overrightarrow{MQ'} = \frac{t_N - t_M}{t_N}\overrightarrow{PA} = \left(1 - \frac{t_M}{t_N}\right)\overrightarrow{PA}`,
  sim_step3: String.raw`1 - \frac{t_M}{t_N} = 2\left(1 - \frac{t_M}{t_R}\right) \iff \textcolor{#E8B866}{\frac{2}{t_R} = \frac{1}{t_M} + \frac{1}{t_N}}`,
  sim_ratio_pair: String.raw`\frac{\overrightarrow{MK}}{\overrightarrow{PA}} = 1 - \frac{t_M}{t_R},\qquad \frac{\overrightarrow{MQ'}}{\overrightarrow{PA}} = 1 - \frac{t_M}{t_N}`,
  polar_eq: String.raw`\text{切点弦 } AB:\;\; \textcolor{#E8B866}{\frac{x_0 x}{a^2} + \frac{y_0 y}{b^2} = 1}`,
  polar_isomorphism: String.raw`\frac{x_A x_0}{a^2} + \frac{y_A y_0}{b^2} = 1,\quad \frac{x_B x_0}{a^2} + \frac{y_B y_0}{b^2} = 1 \;\Longrightarrow\; \text{两点同构确定直线 } AB`,
  secant_param: String.raw`\text{过 } P \text{ 割线参数方程：}\quad \begin{cases} x = x_0 + t\cos\theta \\ y = y_0 + t\sin\theta \end{cases}`,

  // Blackboard #2 (Analytic Geometry Proof via Vieta)
  bb2_1: String.raw`\text{记 } A_0 = \frac{\cos^2\theta}{a^2} + \frac{\sin^2\theta}{b^2},\quad B_0 = \frac{x_0\cos\theta}{a^2} + \frac{y_0\sin\theta}{b^2},\quad C_0 = \frac{x_0^2}{a^2} + \frac{y_0^2}{b^2} - 1`,
  bb2_2: String.raw`PMN \cap AB:\;\; \frac{x_0(x_0+t_R\cos\theta)}{a^2} + \frac{y_0(y_0+t_R\sin\theta)}{b^2} = 1 \implies \textcolor{#E8B866}{t_R = -\frac{C_0}{B_0}}`,
  bb2_3: String.raw`PMN \cap E:\;\; \frac{(x_0+t\cos\theta)^2}{a^2} + \frac{(y_0+t\sin\theta)^2}{b^2} = 1 \implies A_0 t^2 + 2B_0 t + C_0 = 0`,
  bb2_4: String.raw`\text{由韦达定理：}\quad t_M + t_N = -\frac{2B_0}{A_0},\qquad t_M t_N = \frac{C_0}{A_0}`,
  bb2_5: String.raw`\frac{1}{t_M} + \frac{1}{t_N} = \frac{t_M + t_N}{t_M t_N} = \frac{-2B_0 / A_0}{C_0 / A_0} = \textcolor{#7CC8FF}{-\frac{2B_0}{C_0}}`,
  bb2_6: String.raw`\therefore\; \frac{1}{t_M} + \frac{1}{t_N} = \frac{2}{t_R} \implies Q' = Q \implies \textcolor{#6EE7B7}{A, N, Q \text{ 共线}}\;\;(\text{证毕})`,

  // High-Perspective cards
  cross_ratio_def: String.raw`(P, R; M, N) = \frac{PM}{RM} : \frac{PN}{RN} = \frac{t_M(t_N - t_R)}{t_N(t_M - t_R)} = \textcolor{#E8B866}{-1}`,
  proj_step1: String.raw`A(P, R; M, N) = (AP, AB; AM, AN) = \textcolor{#E8B866}{-1}`,
  proj_step2: String.raw`\ell \parallel AP \;\Longrightarrow\; \ell \cap AP = \textcolor{#7CC8FF}{\infty},\quad \ell \cap AB = K,\;\; \ell \cap AN = Q'`,
  proj_step3: String.raw`(\infty, K; M, Q') = \frac{KQ'}{KM} = -1 \implies \textcolor{#6EE7B7}{\overrightarrow{KM} = -\overrightarrow{KQ'}}`,

  bb3_1: String.raw`\text{极点 } P \text{ 与极线 } AB \text{ 调和分割割线 } PMN:\;\; \textcolor{#E8B866}{(P, R; M, N) = -1}`,
  bb3_2: String.raw`\text{由 } A \text{ 点作中心投影，得调和线束：}\;\; A(P, R; M, N) = (AP, AB; AM, AN) = -1`,
  bb3_3: String.raw`\text{作平行截线 } \ell \parallel AP \text{ 过点 } M,\text{ 交 } AB \text{ 于 } K,\text{ 交 } AN \text{ 于 } Q'`,
  bb3_4: String.raw`\text{因 } \ell \parallel AP,\; \ell \text{ 与直线 } AP \text{ 交于无穷远点 } \textcolor{#7CC8FF}{\infty}`,
  bb3_5: String.raw`\text{交比射影不变：}\;\; (\infty, K; M, Q') = \frac{\infty M}{KM} : \frac{\infty Q'}{KQ'} = \frac{KQ'}{KM} = -1`,
  bb3_6: String.raw`\therefore\; \overrightarrow{KM} = -\overrightarrow{KQ'} \implies K \text{ 为 } MQ' \text{ 中点} \implies \textcolor{#6EE7B7}{Q' = Q \;\;(\text{三秒秒杀})}`,

  affine_map: String.raw`\mathcal{T}: (x, y) \longmapsto \left(x,\; \frac{a}{b}y\right) \implies \frac{x^2}{a^2} + \frac{y^2}{b^2} = 1 \;\longrightarrow\; \textcolor{#7CC8FF}{x^2 + y'^2 = a^2}`,
  conic_parabola: String.raw`y^2 = 2px \quad\Longrightarrow\quad \text{极线 } y_0 y = p(x + x_0),\;\; (P, R; M, N) = -1`,
  conic_hyperbola: String.raw`\frac{x^2}{a^2} - \frac{y^2}{b^2} = 1 \quad\Longrightarrow\quad \text{极线 } \frac{x_0 x}{a^2} - \frac{y_0 y}{b^2} = 1,\;\; (P, R; M, N) = -1`,

  // Synthesis matrix
  syn_brute: String.raw`k_{PMN} \to M, N \to Q \to k_{NQ} \stackrel{?}{=} k_{NA}`,
  syn_elem: String.raw`\frac{2}{t_R} = \frac{1}{t_M} + \frac{1}{t_N} = -\frac{2B_0}{C_0}`,
  syn_proj: String.raw`(P, R; M, N) = -1 \xrightarrow{\;\ell \parallel AP\;} (\infty, K; M, Q') = -1`,

  // Practice exercise
  ex_ellipse: String.raw`E:\; \frac{x^2}{4} + \frac{y^2}{3} = 1,\qquad P(4, 0),\qquad A\!\left(1, \tfrac{3}{2}\right),\;\; B\!\left(1, -\tfrac{3}{2}\right)`,
  ex_hint: String.raw`P(4, 0) \text{ 极线 } AB:\; \frac{4x}{4} + 0 = 1 \implies \textcolor{#E8B866}{x = 1}`,
  ex_ans1: String.raw`\text{直线 } NQ \text{ 过 } A \implies (\infty, K; M, Q) = A(P, R; M, N) = -1`,
  ex_ans2: String.raw`\therefore\; K \text{ 为 } MQ \text{ 中点} \implies K \in AB,\;\; \text{即 } K \text{ 恒在定直线 } \textcolor{#6EE7B7}{x = 1} \text{ 上}`,
};

const DIAG_SPECS = {
  // Points & Axes
  pt_P: String.raw`P`,
  pt_P_coord: String.raw`P(x_0, y_0)`,
  pt_A: String.raw`A`,
  pt_B: String.raw`B`,
  pt_M: String.raw`M`,
  pt_N: String.raw`N`,
  pt_R: String.raw`R`,
  pt_K: String.raw`K`,
  pt_Q: String.raw`Q`,
  pt_Qp: String.raw`Q'`,
  pt_O: String.raw`O`,
  pt_inf: String.raw`\infty`,
  ax_x: String.raw`x`,
  ax_y: String.raw`y`,

  // Diagram badges & chips
  ell_eq: String.raw`\frac{x^2}{a^2} + \frac{y^2}{b^2} = 1`,
  circ_eq: String.raw`x^2 + y^2 = a^2`,
  par_eq: String.raw`y^2 = 4x`,
  hyp_eq: String.raw`\frac{x^2}{a^2} - \frac{y^2}{b^2} = 1`,
  chip_par: String.raw`MQ \parallel PA`,
  chip_mid: String.raw`MK = KQ`,
  chip_col: String.raw`A, N, Q \text{ 共线}`,
  chip_sim1: String.raw`\triangle RKM \sim \triangle RAP`,
  chip_sim2: String.raw`\triangle NMQ' \sim \triangle NPA`,
  chip_polar: String.raw`AB:\; \frac{x_0 x}{a^2} + \frac{y_0 y}{b^2} = 1`,
  chip_harm: String.raw`\frac{2}{t_R} = \frac{1}{t_M} + \frac{1}{t_N}`,
  chip_cr: String.raw`(P, R; M, N) = -1`,
  chip_pencil: String.raw`A(P, R; M, N) = -1`,
  chip_inf: String.raw`(\infty, K; M, Q') = -1`,
  chip_inf_dir: String.raw`\ell \parallel AP \to \infty`,
  chip_affine: String.raw`(x, y) \mapsto \left(x, \tfrac{a}{b}y\right)`,
  chip_ex_polar: String.raw`AB:\; x = 1`,
  chip_ex_P: String.raw`P(4, 0)`,
  chip_ex_A: String.raw`A\!\left(1, \tfrac{3}{2}\right)`,
  chip_ex_B: String.raw`B\!\left(1, -\tfrac{3}{2}\right)`,

  // Inline prose math (.inl-math)
  inl_E: String.raw`\frac{x^2}{a^2}+\frac{y^2}{b^2}=1`,
  inl_P: String.raw`P(x_0, y_0)`,
  inl_PA_PB: String.raw`PA,\,PB`,
  inl_A_B: String.raw`A,\,B`,
  inl_PMN: String.raw`PMN`,
  inl_M_N: String.raw`M,\,N`,
  inl_MQ_PA: String.raw`MQ \parallel PA`,
  inl_AB: String.raw`AB`,
  inl_MQ: String.raw`MQ`,
  inl_NQ: String.raw`NQ`,
  inl_A: String.raw`A`,
  inl_Q: String.raw`Q`,
  inl_K: String.raw`K`,
  inl_R: String.raw`R`,
  inl_Qp: String.raw`Q'`,
  inl_R_def: String.raw`R = MN \cap AB`,
  inl_Qp_def: String.raw`Q' = AN \cap \ell_{M\parallel PA}`,
  inl_tM_tR_tN: String.raw`t_M,\,t_R,\,t_N`,
  inl_vec_cond: String.raw`\overrightarrow{MQ'} = 2\overrightarrow{MK}`,
  inl_harm: String.raw`\frac{2}{t_R} = \frac{1}{t_M} + \frac{1}{t_N}`,
  inl_polar: String.raw`\frac{x_0 x}{a^2} + \frac{y_0 y}{b^2} = 1`,
  inl_param: String.raw`x = x_0 + t\cos\theta,\; y = y_0 + t\sin\theta`,
  inl_A0: String.raw`A_0`,
  inl_tR: String.raw`t_R = -\frac{C_0}{B_0}`,
  inl_cr: String.raw`(P, R; M, N) = -1`,
  inl_pencil: String.raw`A(P, R; M, N) = -1`,
  inl_inf_cr: String.raw`(\infty, K; M, Q') = -1`,
  inl_inf: String.raw`\infty`,
  inl_ell_AP: String.raw`\ell \parallel AP`,
  inl_AP: String.raw`AP`,
  inl_KM_KQ: String.raw`\overrightarrow{KM} = -\overrightarrow{KQ'}`,
  inl_affine: String.raw`(x, y) \mapsto \left(x, \tfrac{a}{b}y\right)`,
  inl_parabola: String.raw`y^2 = 4x`,
  inl_hyperbola: String.raw`\frac{x^2}{a^2} - \frac{y^2}{b^2} = 1`,
  inl_ex_E: String.raw`\frac{x^2}{4}+\frac{y^2}{3}=1`,
  inl_ex_P: String.raw`P(4,0)`,
  inl_ex_x1: String.raw`x=1`,
  inl_ANQ: String.raw`A, N, Q`,
};

function renderFormula(texStr, display, preserveCurrentColor) {
  const node = html.convert(texStr, { display });
  let inner = adaptor.innerHTML(node);
  if (!preserveCurrentColor) {
    inner = inner.replace(/currentColor/g, TEXT_PRIMARY);
  }
  if (inner.includes("mjx-merror")) {
    throw new Error(`MathJax error in formula: ${texStr}\n${inner}`);
  }
  return inner;
}

const displayOut = {};
for (const [k, v] of Object.entries(DISPLAY_SPECS)) {
  displayOut[k] = renderFormula(v, true, false);
}

const diagOut = {};
for (const [k, v] of Object.entries(DIAG_SPECS)) {
  diagOut[k] = renderFormula(v, false, true);
}

const banner = `// Auto-generated by scripts/build_latex_svgs.mjs — DO NOT EDIT\n`;
const jsContent =
  banner +
  `window.__LATEX_SVGS__ = ${JSON.stringify(displayOut, null, 2)};\n` +
  `window.__DIAG_SVGS__ = ${JSON.stringify(diagOut, null, 2)};\n`;

const outPath = path.join(ROOT, "latex_svgs.js");
fs.writeFileSync(outPath, jsContent, "utf8");
console.log(
  `Generated ${outPath}: ${Object.keys(displayOut).length} display SVGs, ${Object.keys(diagOut).length} diagram/inline SVGs.`
);
