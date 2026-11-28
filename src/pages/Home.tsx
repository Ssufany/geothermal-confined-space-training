import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { Activity, ArrowRight, BookOpen, CheckCircle2, Download, HeartPulse, Mouse, Move, Pause, Play, RotateCcw, ShieldCheck, TriangleAlert, Volume2, VolumeX, Wind, X } from "lucide-react";
import { dispatchGame, getGameSnapshot, startGame, stopGame, subscribeGame } from "@/game/boot";
import type { GameSnapshot, TrainingReport } from "@/game/controller";
import { GAS_SEQUENCE, LAYERS, type LayerId } from "@/game/systems/gas";
import thresholds from "@/data/thresholds.json";

const layerNames: Record<LayerId, string> = { upper: "上层", middle: "中层", lower: "下层" };
const action = (name: Parameters<typeof dispatchGame>[0], payload?: unknown) => () => dispatchGame(name, payload);

function levelScore(report: TrainingReport, level: 5 | 7): string {
  return report.completedLevels.includes(level) ? `${report.levelScores[String(level)]} 分` : "未培训";
}

function downloadCsv(report: TrainingReport): void {
  const esc = (v: unknown) => `"${String(v).replaceAll('"', '""')}"`;
  const rows: unknown[][] = [["培训完成时间", report.completedAt], ["总分", report.total], ["第 5 关得分", levelScore(report, 5)], ["第 7 关得分", levelScore(report, 7)], [], ["关卡", "错误操作", "扣分", "正确做法"]];
  for (const e of report.errors) rows.push([e.level, e.action, e.deduction, e.correction]);
  const csv = "\ufeff" + rows.map(r => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = `有限空间培训成绩-${report.completedAt.slice(0, 10)}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function TitleScreen({ snapshot }: { snapshot: GameSnapshot | null }) {
  return <section className="title-screen">
    <div className="title-brand"><ShieldCheck size={20} /> 地热安全实训 <span>GEOTHERMAL SAFETY</span></div>
    <div className="title-copy">
      <p className="eyebrow">有限空间中毒窒息 · 交互式演练</p>
      <h1>井下<span>有限空间</span></h1>
      <p className="title-lead">先通风、再检测、后作业。<br />面对突发中毒，科学施救，绝不盲目进入。</p>
      <div className="title-actions">
        <button className="primary big" onClick={action("start")}>开始培训 <ArrowRight size={20} /></button>
        <button className="secondary big" onClick={action("startRescue")}>单独演练应急救援</button>
      </div>
      <p className="title-note">最小可玩版：第 5 关气体检测 + 第 7 关应急救援</p>
    </div>
    <div className="title-footer">
      <span><Move size={16} /> WASD / 方向键移动</span><span><Mouse size={16} /> 拖动画面旋转视角</span><span><kbd>E</kbd> 交互</span>
      {snapshot && snapshot.bestScore > 0 && <strong>本地最佳成绩 {snapshot.bestScore} 分</strong>}
    </div>
  </section>;
}

function TopHud({ s }: { s: GameSnapshot }) {
  return <>
    <header className="top-hud">
      <div className="mission"><span className="mission-index">{s.level === 5 ? "05" : "07"}</span><div><small>{s.levelTitle}</small><strong>{s.objective}</strong></div></div>
      <div className="hud-actions">
        {s.level === 7 && <div className={`rescue-clock ${s.rescueRemaining < 30 ? "urgent" : ""}`}><small>救援剩余</small><b>{Math.ceil(s.rescueRemaining)} s</b></div>}
        <div className="score-chip"><small>当前得分</small><b>{s.score}</b></div>
        <button className="icon-button" aria-label={s.muted ? "开启声音" : "静音"} onClick={action("mute")}>{s.muted ? <VolumeX /> : <Volume2 />}</button>
        <button className="icon-button" aria-label="暂停" onClick={action("pause")}><Pause /></button>
      </div>
    </header>
    <aside className="status-panel">
      <div className="status-line"><Activity size={17} /><span>健康状态</span><b className={`symptom symptom-${s.symptom}`}>{s.symptom}</b></div>
      <div className="meter health"><i style={{ width: `${s.health}%` }} /></div>
      <div className="status-numbers"><span>生命值 {Math.ceil(s.health)}</span><span>累积暴露 {s.exposure.toFixed(1)}</span></div>
      {s.level === 5 && <>
        <div className="status-line fan-line"><Wind size={17} /><span>机械通风</span><b>{s.ventilationActive ? "运行中" : "未启动"}</b></div>
        <div className="meter"><i style={{ width: `${s.ventilationProgress * 100}%` }} /></div>
        <small className="config-note">判定值以公司制度为准</small>
      </>}
    </aside>
  </>;
}

function DetectorPanel({ s }: { s: GameSnapshot }) {
  return <div className="modal-shade"><section className="detector-panel modal-wide">
    <div className="modal-head"><div><small>泵吸式长管采样器</small><h2>井外分层气体检测</h2></div><button className="icon-button" aria-label="关闭检测面板" onClick={action("closePanel")}><X /></button></div>
    <div className="sequence-note">每层均按 <b>氧气 → 可燃气 → 有毒气体</b> 顺序记录</div>
    <div className="layer-list">
      {LAYERS.map(layer => {
        const r = s.readings[layer]; const done = s.measured.includes(layer);
        return <article className={`layer-row ${r ? (r.safe ? "safe" : "unsafe") : ""}`} key={layer}>
          <div className="layer-title"><span>{layerNames[layer]}</span><small>{layer === "upper" ? "井口上部" : layer === "middle" ? "井体中部" : "井底下部"}</small></div>
          {r ? <div className="readings">{GAS_SEQUENCE.map(g => <div key={g.key}><small>{g.label}</small><b>{r[g.key].toFixed(g.key === "co2" ? 2 : 1)} <em>{g.unit}</em></b></div>)}</div> : <p className="not-measured">尚未采样</p>}
          <div className="layer-action">
            {r && <span className={r.safe ? "safe-text" : "unsafe-text"}>{r.safe ? "合格" : r.reasons.join("；")}</span>}
            <button className={done ? "secondary" : "primary"} disabled={done} onClick={action("measure", layer)}>{done ? "已记录" : `采集${layerNames[layer]}`}</button>
          </div>
        </article>;
      })}
    </div>
    <div className="threshold-note">默认：O₂ {thresholds.oxygen.min}%～{thresholds.oxygen.max}%｜H₂S＜{thresholds.h2sLowPpm} ppm｜CO＜{thresholds.coLowPpm} ppm｜可燃气 ≤{thresholds.lelMaxPercent}% LEL。以公司制度为准。</div>
    <div className="modal-actions wrap">
      {s.canReventilate && <button className="primary" onClick={action("reventilate")}><Wind size={18} /> 返回继续通风</button>}
      {s.canRecord && <button className="primary" onClick={action("record")}><CheckCircle2 size={18} /> 确认合格并记录作业票</button>}
      {!s.ventilationActive && !s.allMeasured && <button className="danger-ghost" onClick={action("smellUnsafe")}>错误演示：闻一下没味道就下井</button>}
      {s.measured.length > 0 && !s.allMeasured && !s.allSafe && <button className="danger-ghost" onClick={action("unsafeEntry")}>错误演示：只测井口并下井</button>}
    </div>
  </section></div>;
}

function CprPanel({ s }: { s: GameSnapshot }) {
  return <div className="modal-shade"><section className="cpr-panel">
    <div className="modal-head"><div><small>伤员无正常呼吸 · 简化训练</small><h2>心肺复苏 30 : 2</h2></div><HeartPulse size={34} /></div>
    {s.stage === "cpr" ? <>
      <div className="cpr-count"><b>{s.cprCount}</b><span>/ 30 次按压</span></div>
      <div className="rhythm"><i /><span>目标节奏 100～120 次 / 分</span></div>
      <p className={`cpr-feedback ${s.cprFeedback.includes("偏") ? "warning" : ""}`}>{s.cprFeedback}</p>
      <button className="cpr-button" onClick={action("cpr")}>按 压<small>或按空格键</small></button>
      <p className="training-disclaimer">本游戏只训练流程与节奏，实际急救须接受线下专业培训。</p>
    </> : <>
      <div className="cpr-complete"><CheckCircle2 size={42} /><h3>30 次按压完成</h3><p>{s.cprFeedback}</p></div>
      <button className="primary big full" onClick={action("breath")}>完成 2 次人工呼吸（简化操作）</button>
    </>}
  </section></div>;
}

function MobileControls({ s }: { s: GameSnapshot }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const active = useRef(false);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!active.current) return;
    const dx = Math.max(-48, Math.min(48, e.clientX - origin.current.x));
    const dy = Math.max(-48, Math.min(48, e.clientY - origin.current.y));
    setKnob({ x: dx, y: dy }); dispatchGame("virtualMove", { x: dx / 48, z: -dy / 48 });
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    active.current = false; e.currentTarget.releasePointerCapture(e.pointerId); setKnob({ x: 0, y: 0 }); dispatchGame("virtualMove", { x: 0, z: 0 });
  };
  return <div className="mobile-controls">
    <div className="joystick" aria-label="虚拟移动摇杆" onPointerDown={e => { active.current = true; origin.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <span style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
    {s.interactionLabel && <button className="mobile-interact" onClick={action("interact")}>交互</button>}
  </div>;
}

function ReportScreen({ s }: { s: GameSnapshot }) {
  if (!s.report) return null;
  return <div className="modal-shade"><section className="report-panel modal-wide">
    <div className="report-hero"><div><small>培训完成</small><h2>成绩报告</h2><p>{new Date(s.report.completedAt).toLocaleString("zh-CN")}</p></div><div className="total-score"><b>{s.report.total}</b><span>总分</span></div></div>
    <div className="level-scores"><div><span>第 5 关 · 气体检测</span><b>{levelScore(s.report, 5)}</b></div><div><span>第 7 关 · 应急救援</span><b>{levelScore(s.report, 7)}</b></div></div>
    <div className="error-report"><h3>错误与纠正</h3>{s.report.errors.length === 0 ? <p className="perfect"><CheckCircle2 size={18} /> 本次未记录错误操作，关键流程完成正确。</p> : s.report.errors.map((e, i) => <div className="error-row" key={i}><span>第 {e.level} 关</span><div><b>{e.action} <em>-{e.deduction} 分</em></b><p>{e.correction}</p></div></div>)}</div>
    <p className="storage-note">成绩已保存在此浏览器 localStorage，不会跨设备同步；清除浏览器数据会丢失。</p>
    <div className="modal-actions wrap"><button className="primary" onClick={() => downloadCsv(s.report!)}><Download size={18} /> 导出 CSV</button><button className="secondary" onClick={action("start")}><RotateCcw size={18} /> 重新培训</button><button className="secondary" onClick={action("title")}>返回首页</button></div>
  </section></div>;
}

function GameOverlay({ s }: { s: GameSnapshot }) {
  if (s.status === "victory") return <ReportScreen s={s} />;
  return <>
    <TopHud s={s} />
    {s.notice && <div className="toast"><BookOpen size={18} />{s.notice}</div>}
    <div className="interaction-zone">
      {s.dangerLabel && <button className="danger-action" onClick={action("interact")}><TriangleAlert size={18} />{s.dangerLabel}</button>}
      {s.interactionLabel && !s.detectorOpen && !s.cprOpen && <button className="interaction-prompt" onClick={action("interact")}><kbd>E</kbd>{s.interactionLabel}</button>}
    </div>
    <div className="desktop-hint">WASD 移动 · 拖动画面转向 · E 交互 · Esc 暂停</div>
    <MobileControls s={s} />
    {s.detectorOpen && <DetectorPanel s={s} />}
    {s.cprOpen && <CprPanel s={s} />}
    {s.introVisible && <div className="modal-shade"><section className="intro-panel"><span className="level-badge">{s.level === 5 ? "LEVEL 05" : "LEVEL 07"}</span><h2>{s.levelTitle}</h2><p>{s.intro}</p>{s.level === 5 ? <ul><li>启动防爆风机，完成机械通风</li><li>井外采集上、中、下三层气体</li><li>全部合格后方可记录并进入下一关</li></ul> : <ul><li>先阻止盲目施救，再呼救报警</li><li>优先使用三脚架绞盘实施非进入式救援</li><li>完成简化心肺复苏节奏训练</li></ul>}<button className="primary big full" onClick={action("dismissIntro")}>明白，开始操作 <ArrowRight size={19} /></button></section></div>}
    {s.status === "paused" && <div className="modal-shade"><section className="pause-panel"><Pause size={38} /><h2>培训已暂停</h2><p>当前关卡进度已保留。</p><button className="primary big full" onClick={action("resume")}><Play size={18} /> 继续培训</button><button className="secondary full" onClick={action("retry")}><RotateCcw size={18} /> 重新开始本关</button><button className="text-button" onClick={action("title")}>返回首页</button></section></div>}
    {s.status === "gameover" && <div className="modal-shade danger-shade"><section className="failure-panel"><TriangleAlert size={44} /><small>事故复盘</small><h2>操作导致事故</h2><p>{s.failureReason}</p><div className="correction"><b>正确做法</b><span>{s.errors.at(-1)?.correction ?? "严格遵守作业流程与监护要求。"}</span></div><button className="primary big full" onClick={action("retry")}><RotateCcw size={18} /> 重试本关</button><button className="secondary full" onClick={action("title")}>返回首页</button></section></div>}
    {s.levelComplete && s.level === 5 && <div className="modal-shade"><section className="intro-panel success-panel"><CheckCircle2 size={48} /><small>LEVEL 05 COMPLETE</small><h2>分层检测已完成</h2><p>三层读数合格并已填入作业票。下一关将切换到监护人视角，处理井下人员突然倒地。</p><button className="primary big full" onClick={action("next")}>进入第 7 关 <ArrowRight size={19} /></button></section></div>}
  </>;
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapshot = useSyncExternalStore(subscribeGame, getGameSnapshot, () => null);
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    startGame(canvas); return () => stopGame();
  }, []);
  const severe = snapshot && snapshot.status === "playing" && ["中度", "重度", "意识丧失"].includes(snapshot.symptom);
  return <div id="game-root" className={severe ? `health-${snapshot.symptom}` : ""}>
    <canvas id="game-canvas" ref={canvasRef} />
    <div id="ui-overlay">{!snapshot || snapshot.status === "title" ? <TitleScreen snapshot={snapshot} /> : <GameOverlay s={snapshot} />}</div>
  </div>;
}
