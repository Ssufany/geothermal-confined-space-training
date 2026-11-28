import gasLevel from "@/data/levels/05-gas.json";
import rescueLevel from "@/data/levels/07-rescue.json";
import knowledge from "@/data/knowledge-cards.json";
import thresholds from "@/data/thresholds.json";
import { AudioSystem } from "./audio";
import { GameLoop } from "./engine";
import { Input } from "./input";
import { StationScene } from "./scene";
import { storage } from "./storage";
import { GasModel, LAYERS, type LayerId, type LayerReading } from "./systems/gas";
import { HealthSystem, type Symptom } from "./systems/health";
import { ScoringSystem, type ErrorRecord } from "./systems/scoring";

export type GameStatus = "title" | "playing" | "paused" | "gameover" | "victory";
export type GameAction = "start" | "startRescue" | "dismissIntro" | "interact" | "measure" | "reventilate" | "record" |
  "unsafeEntry" | "smellUnsafe" | "next" | "retry" | "pause" | "resume" | "title" | "mute" | "closePanel" | "cpr" | "breath" | "virtualMove";
export interface TrainingReport { version: 1; completedAt: string; total: number; completedLevels: Array<5 | 7>; levelScores: Record<string, number>; errors: ErrorRecord[] }
export interface GameSnapshot {
  status: GameStatus; level: 5 | 7 | null; levelTitle: string; stage: string; objective: string; intro: string; introVisible: boolean;
  health: number; symptom: Symptom; exposure: number; score: number; errors: ErrorRecord[]; notice: string;
  interactionLabel: string; dangerLabel: string; detectorOpen: boolean; cprOpen: boolean; measured: LayerId[];
  readings: Partial<Record<LayerId, LayerReading>>; ventilationProgress: number; ventilationActive: boolean;
  allMeasured: boolean; allSafe: boolean; canReventilate: boolean; canRecord: boolean; levelComplete: boolean;
  rescueRemaining: number; liftProgress: number; cprCount: number; cprGood: number; cprFeedback: string;
  muted: boolean; report: TrainingReport | null; bestScore: number; failureReason: string;
}

const emptyReport: TrainingReport | null = null;
const cloneReading = (r: LayerReading): LayerReading => ({ ...r, reasons: [...r.reasons] });

export class TrainingController {
  readonly scene: StationScene;
  private readonly loop: GameLoop;
  private readonly gas = new GasModel();
  private readonly health = new HealthSystem();
  private readonly scoring = new ScoringSystem();
  private status: GameStatus = "title";
  private level: 5 | 7 | null = null;
  private stage = "title";
  private snapshot: GameSnapshot;
  private readonly listeners = new Set<() => void>();
  private emitClock = 0;
  private clock = 0;
  private yaw = 0;
  private virtualX = 0;
  private virtualZ = 0;
  private introVisible = false;
  private detectorOpen = false;
  private cprOpen = false;
  private measured: LayerId[] = [];
  private readings: Partial<Record<LayerId, LayerReading>> = {};
  private notice = "";
  private noticeUntil = 0;
  private interactionLabel = "";
  private dangerLabel = "";
  private levelComplete = false;
  private failureReason = "";
  private collapsing = false;
  private rescueRemaining = 0;
  private liftTime = 0;
  private cprCount = 0;
  private cprGood = 0;
  private cprFeedback = "等待第一次按压";
  private lastCprAt = 0;
  private report: TrainingReport | null = emptyReport;
  private readonly completedLevels = new Set<5 | 7>();
  private bestScore = storage.get<number>("trainingBestScore", 0);
  private checkpointScore = 100;
  private checkpointErrors = 0;
  private wrongOrderClock = 0;

  constructor(canvas: HTMLCanvasElement, private readonly input: Input, private readonly audio: AudioSystem) {
    this.scene = new StationScene(canvas);
    this.loop = new GameLoop({ update: dt => this.update(dt), render: () => this.render() });
    this.snapshot = this.makeSnapshot();
  }

  startLoop(): void { this.loop.start(); }
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getSnapshot = (): GameSnapshot => this.snapshot;
  private emit(): void { this.snapshot = this.makeSnapshot(); for (const fn of this.listeners) fn(); }

  dispatch(action: GameAction, payload?: unknown): void {
    switch (action) {
      case "start": this.startLevel(5, true); break;
      case "startRescue": this.startLevel(7, true); break;
      case "dismissIntro": this.introVisible = false; this.audio.sfx("ui"); break;
      case "interact": this.interact(); break;
      case "measure": this.measure(payload as LayerId); break;
      case "reventilate": this.reventilate(); break;
      case "record": this.recordGas(); break;
      case "unsafeEntry": this.unsafeEntry(false); break;
      case "smellUnsafe": this.unsafeEntry(true); break;
      case "next": if (this.levelComplete && this.level === 5) this.startLevel(7, false); break;
      case "retry": this.retry(); break;
      case "pause": this.pause(); break;
      case "resume": this.resume(); break;
      case "title": this.goTitle(); break;
      case "mute": this.audio.toggleMute(); break;
      case "closePanel": this.detectorOpen = false; this.cprOpen = false; break;
      case "cpr": this.compress(); break;
      case "breath": this.finishRescue(); break;
      case "virtualMove": {
        const p = payload as { x: number; z: number }; this.virtualX = p.x; this.virtualZ = p.z; break;
      }
    }
    this.emit();
  }

  private startLevel(level: 5 | 7, resetScore: boolean): void {
    if (resetScore) { this.scoring.reset(); this.completedLevels.clear(); }
    this.level = level; this.status = "playing"; this.stage = level === 5 ? "ventilate" : "stop";
    this.gas.reset(); this.health.reset(); this.scene.setLevel(level);
    this.introVisible = true; this.detectorOpen = false; this.cprOpen = false; this.levelComplete = false;
    this.failureReason = ""; this.collapsing = false; this.report = null; this.measured = []; this.readings = {};
    this.notice = ""; this.liftTime = 0; this.rescueRemaining = thresholds.rescueLimitSeconds; this.cprCount = 0; this.cprGood = 0;
    this.cprFeedback = "等待第一次按压"; this.lastCprAt = 0; this.yaw = 0; this.virtualX = 0; this.virtualZ = 0;
    this.checkpointScore = this.scoring.total; this.checkpointErrors = this.scoring.errors.length;
    this.audio.startMusic(); this.audio.sfx("ui");
  }

  private retry(): void {
    if (!this.level) return;
    this.scoring.total = this.checkpointScore;
    this.scoring.errors.splice(this.checkpointErrors);
    this.startLevel(this.level, false);
  }

  private goTitle(): void {
    this.status = "title"; this.level = null; this.stage = "title"; this.introVisible = false;
    this.detectorOpen = false; this.cprOpen = false; this.audio.stopMusic(); this.virtualX = 0; this.virtualZ = 0;
  }
  private pause(): void { if (this.status === "playing") { this.status = "paused"; this.virtualX = 0; this.virtualZ = 0; this.audio.sfx("ui"); } }
  private resume(): void { if (this.status === "paused") { this.status = "playing"; this.audio.sfx("ui"); } }

  private setNotice(text: string, seconds = 4): void { this.notice = text; this.noticeUntil = this.clock + seconds; }

  private update(dt: number): void {
    this.clock += dt;
    if (this.input.consumeAction("Escape")) {
      if (this.status === "paused") this.resume();
      else this.pause();
    }
    if (this.status === "title") {
      if (this.input.consumeAction("Space")) { this.startLevel(5, true); this.introVisible = false; }
      this.scene.update(dt, false, 0, false, this.yaw); this.emitIfNeeded(dt); return;
    }
    if (this.status !== "playing") { this.scene.update(dt, false, 0, false, this.yaw); this.emitIfNeeded(dt); return; }
    if (this.input.consumeAction("Space") && this.stage === "cpr" && this.cprOpen) this.compress();
    if (this.input.consumeAction("KeyE") && !this.introVisible) this.interact();
    const look = this.input.consumeLook(); this.yaw += look.yaw;
    if (this.notice && this.clock > this.noticeUntil) this.notice = "";
    const blocked = this.introVisible || this.detectorOpen || this.cprOpen || this.levelComplete || this.collapsing;
    let moving = false;
    if (!blocked) moving = this.scene.movePlayer(this.input.moveX + this.virtualX, this.input.moveZ + this.virtualZ, this.yaw, dt);
    this.updateInteraction();
    if (this.level === 5) this.updateGasLevel(dt);
    if (this.level === 7) this.updateRescue(dt);
    if (this.collapsing) {
      this.health.applyExposure(this.gas.expose("lower", dt) * 1.5);
      if (this.health.collapsed) this.fail(this.failureReason);
    }
    this.scene.update(dt, this.gas.isVentilating, this.gas.ventilationProgress, moving, this.yaw);
    this.emitIfNeeded(dt);
  }

  private emitIfNeeded(dt: number): void {
    this.emitClock += dt; if (this.emitClock >= 0.1) { this.emitClock = 0; this.emit(); }
  }

  private updateGasLevel(dt: number): void {
    this.gas.update(dt);
    if (this.stage === "ventilating" && this.gas.fullyVentilated) {
      this.stage = "detect"; this.setNotice("通风时长已达到，请在井外分层检测。", 4); this.audio.sfx("pickup");
    }
  }

  private updateRescue(dt: number): void {
    if (this.levelComplete || this.collapsing) return;
    this.rescueRemaining = Math.max(0, this.rescueRemaining - dt);
    if (this.rescueRemaining <= 0) { this.fail(rescueLevel.feedback.timeout); return; }
    if (this.stage === "lifting") {
      this.liftTime += dt; const p = Math.min(1, this.liftTime / 3);
      this.scene.setVictimLift(p);
      if (p >= 1) { this.stage = "assess"; this.setNotice("伤员已出井，请判断意识与呼吸。", 4); this.audio.sfx("pickup"); }
    }
  }

  private updateInteraction(): void {
    this.interactionLabel = ""; this.dangerLabel = "";
    if (!this.level || this.introVisible || this.levelComplete || this.collapsing) return;
    const nearest = this.level === 7 && this.stage === "assess" && (this.scene.nearest(["victim"])?.distance ?? Infinity) <= 2.6
      ? this.scene.nearest(["victim"])
      : this.scene.nearest(["fan", "well", "coworker", "alarm", "winch", "victim"]);
    if (!nearest || nearest.distance > 2.6) return;
    if (this.level === 5) {
      if (nearest.id === "fan") this.interactionLabel = gasLevel.actions.startFan;
      if (nearest.id === "well") this.interactionLabel = gasLevel.actions.openDetector;
      if (nearest.id === "well" && !this.gas.fullyVentilated) this.dangerLabel = "查看未经检测入井的错误演示";
    } else {
      const labels: Record<string, string> = {
        coworker: rescueLevel.actions.stop, alarm: rescueLevel.actions.alarm, winch: rescueLevel.actions.winch, victim: rescueLevel.actions.assess,
      };
      this.interactionLabel = labels[nearest.id] ?? "";
      if (nearest.id === "well" && this.stage === "stop") this.dangerLabel = rescueLevel.actions.blindEntry;
    }
  }

  private interact(): void {
    if (this.status !== "playing" || this.introVisible || this.levelComplete || this.collapsing) return;
    const nearest = this.level === 7 && this.stage === "assess" && (this.scene.nearest(["victim"])?.distance ?? Infinity) <= 2.6
      ? this.scene.nearest(["victim"])
      : this.scene.nearest(["fan", "well", "coworker", "alarm", "winch", "victim"]);
    if (!nearest || nearest.distance > 2.6) { this.setNotice("请靠近高亮设备或人员，再按 E 操作。", 2.5); return; }
    if (this.level === 5) {
      if (nearest.id === "fan") { this.startFan(); return; }
      if (nearest.id === "well") { this.detectorOpen = true; this.audio.sfx("ui"); return; }
      this.setNotice("本关只需操作防爆风机和泵吸式分层检测面板。", 3); return;
    }
    if (nearest.id === "well" && this.stage === "stop") { this.blindEntry(); return; }
    if (this.stage === "stop" && nearest.id === "coworker") {
      this.stage = "alarm"; this.setNotice(rescueLevel.feedback.stopped); this.audio.sfx("pickup"); return;
    }
    if (this.stage === "alarm" && nearest.id === "alarm") {
      this.stage = "winch"; this.setNotice(rescueLevel.feedback.alarmed); this.audio.sfx("pickup"); return;
    }
    if (this.stage === "winch" && nearest.id === "winch") {
      this.stage = "lifting"; this.liftTime = 0; this.setNotice(rescueLevel.feedback.lifting); this.audio.sfx("pickup"); return;
    }
    if (this.stage === "assess" && nearest.id === "victim") {
      this.stage = "cpr"; this.cprOpen = true; this.cprCount = 0; this.cprGood = 0; this.lastCprAt = 0;
      this.cprFeedback = "开始按压：保持每分钟 100～120 次"; this.audio.sfx("ui"); return;
    }
    if (["stop", "alarm", "winch"].includes(this.stage) && ["coworker", "alarm", "winch"].includes(nearest.id)) {
      if (this.clock > this.wrongOrderClock) {
        this.scoring.penalize(7, "救援顺序错误", rescueLevel.scoring.wrongOrder, rescueLevel.feedback.wrongOrder);
        this.wrongOrderClock = this.clock + 2;
      }
      this.setNotice(rescueLevel.feedback.wrongOrder); this.audio.sfx("hit"); return;
    }
    this.setNotice("当前步骤不能这样操作，请查看顶部任务提示。", 3);
  }

  private startFan(): void {
    if (this.level !== 5 || this.stage === "pass" || this.levelComplete) return;
    this.gas.startVentilation(); this.stage = "ventilating"; this.detectorOpen = false;
    this.setNotice("风机已启动，风管向井底送风。", 3); this.audio.sfx("move");
  }

  private measure(layer: LayerId): void {
    if (this.level !== 5 || !this.detectorOpen || !LAYERS.includes(layer)) return;
    if (this.measured.includes(layer)) { this.setNotice("该层已经记录，可查看读数。", 2); return; }
    this.measured.push(layer); this.readings[layer] = this.gas.read(layer); this.audio.sfx("pickup");
    if (this.measured.length === 3) {
      const safe = LAYERS.every(l => this.readings[l]?.safe);
      if (safe) { this.stage = "pass"; this.setNotice(gasLevel.feedback.passed, 5); this.audio.sfx("win"); }
      else { this.stage = "detect"; this.setNotice(gasLevel.feedback.failedReading, 6); this.audio.sfx("hit"); }
    } else this.setNotice("已按氧气→可燃气→有毒气体顺序记录本层读数。", 2.5);
  }

  private reventilate(): void {
    this.measured = []; this.readings = {}; this.detectorOpen = false; this.gas.startVentilation(); this.stage = "ventilating";
    this.setNotice("已返回通风。通风结束后须重新完成三层检测。", 4);
  }

  private recordGas(): void {
    if (this.level !== 5 || this.stage !== "pass") return;
    this.completedLevels.add(5);
    this.levelComplete = true; this.stage = "complete"; this.detectorOpen = false; this.audio.sfx("win");
  }

  private unsafeEntry(smell: boolean): void {
    if (this.level !== 5 || this.gas.fullyVentilated || this.collapsing) return;
    const deduction = smell ? gasLevel.scoring.smellEntry : gasLevel.scoring.incompleteEntry;
    const correction = smell ? knowledge.smell.body : knowledge.layering.body;
    this.scoring.penalize(5, smell ? "凭气味判断并入井" : "未完成分层检测并入井", deduction, correction);
    this.failureReason = smell ? gasLevel.feedback.unsafeSmell : gasLevel.feedback.unsafeEntry;
    this.collapsing = true; this.detectorOpen = false; this.setNotice("头痛、头晕、视线模糊……暴露正在加重", 8); this.audio.sfx("hit");
  }

  private blindEntry(): void {
    if (this.level !== 7 || this.collapsing) return;
    this.scoring.penalize(7, "盲目下井救人", rescueLevel.scoring.blindEntry, knowledge.blindRescue.body);
    this.failureReason = rescueLevel.feedback.blindEntry; this.collapsing = true;
    this.setNotice("救援者出现头晕、意识丧失，事故扩大为两人倒地。", 8); this.audio.sfx("hit");
  }

  private compress(): void {
    if (this.level !== 7 || this.stage !== "cpr" || !this.cprOpen || this.cprCount >= 30) return;
    const now = performance.now() / 1000;
    if (this.lastCprAt > 0) {
      const interval = now - this.lastCprAt;
      if (interval >= 0.48 && interval <= 0.62) { this.cprGood++; this.cprFeedback = "节奏正确"; }
      else if (interval < 0.48) this.cprFeedback = "偏快，请稍慢";
      else this.cprFeedback = "偏慢，请稍快";
    }
    this.lastCprAt = now; this.cprCount++; this.audio.sfx("move");
    if (this.cprCount >= 30) {
      if (this.cprGood < 20) this.scoring.penalize(7, "心肺复苏按压节奏不准确", rescueLevel.scoring.poorCpr, "按压目标为每分钟 100～120 次。");
      this.stage = "breath"; this.cprFeedback = `30 次按压完成，${this.cprGood} 次间隔处于目标节奏`; this.audio.sfx("pickup");
    }
  }

  private finishRescue(): void {
    if (this.level !== 7 || this.stage !== "breath") return;
    this.cprOpen = false; this.stage = "complete"; this.levelComplete = true; this.status = "victory";
    this.completedLevels.add(7);
    const score = this.scoring.snapshot();
    this.report = { version: 1, completedAt: new Date().toISOString(), total: score.total, completedLevels: [...this.completedLevels], levelScores: score.levelScores, errors: score.errors };
    this.bestScore = Math.max(this.bestScore, score.total); storage.set("trainingBestScore", this.bestScore); storage.set("trainingReport", this.report);
    this.audio.sfx("win");
  }

  private fail(reason: string): void {
    if (this.status === "gameover") return;
    this.status = "gameover"; this.collapsing = false; this.failureReason = reason;
    this.detectorOpen = false; this.cprOpen = false; this.audio.sfx("lose");
  }

  private currentObjective(): string {
    if (this.level === 5) return gasLevel.objectives[this.stage as keyof typeof gasLevel.objectives] ?? "完成气体检测";
    if (this.level === 7) return rescueLevel.objectives[this.stage as keyof typeof rescueLevel.objectives] ?? "完成应急救援";
    return "选择培训关卡";
  }

  private makeSnapshot(): GameSnapshot {
    const readings: Partial<Record<LayerId, LayerReading>> = {};
    for (const layer of LAYERS) if (this.readings[layer]) readings[layer] = cloneReading(this.readings[layer]);
    const allMeasured = this.measured.length === 3;
    const allSafe = allMeasured && LAYERS.every(l => this.readings[l]?.safe);
    return {
      status: this.status, level: this.level, levelTitle: this.level === 5 ? gasLevel.title : this.level === 7 ? rescueLevel.title : "地热井下有限空间",
      stage: this.stage, objective: this.currentObjective(), intro: this.level === 5 ? gasLevel.intro : this.level === 7 ? rescueLevel.intro : "",
      introVisible: this.introVisible, health: this.health.value, symptom: this.health.symptom, exposure: this.health.exposure,
      score: this.scoring.total, errors: this.scoring.errors.map(e => ({ ...e })), notice: this.notice,
      interactionLabel: this.interactionLabel, dangerLabel: this.dangerLabel, detectorOpen: this.detectorOpen, cprOpen: this.cprOpen,
      measured: [...this.measured], readings, ventilationProgress: this.gas.ventilationProgress, ventilationActive: this.gas.isVentilating,
      allMeasured, allSafe, canReventilate: allMeasured && !allSafe, canRecord: this.stage === "pass", levelComplete: this.levelComplete,
      rescueRemaining: this.rescueRemaining, liftProgress: Math.min(1, this.liftTime / 3), cprCount: this.cprCount, cprGood: this.cprGood,
      cprFeedback: this.cprFeedback, muted: this.audio.muted, report: this.report, bestScore: this.bestScore, failureReason: this.failureReason,
    };
  }

  getPlayerPosition(): { x: number; y: number; z: number } {
    return { x: this.scene.player.position.x, y: this.scene.player.position.y, z: this.scene.player.position.z };
  }
  getMetrics(): ReturnType<StationScene["metrics"]> { return this.scene.metrics(); }
  private render(): void { this.scene.render(); window.__GAME_READY__ = true; }
  dispose(): void { this.loop.stop(); this.scene.dispose(); this.listeners.clear(); }
}
