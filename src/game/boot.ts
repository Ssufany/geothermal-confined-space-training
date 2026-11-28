import { TrainingController, type GameAction, type GameSnapshot } from "./controller";
import { Input } from "./input";
import { AudioSystem } from "./audio";

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number };
    __trainingProbe?: () => GameSnapshot | null;
    __gameMetrics?: () => { calls: number; triangles: number; geometries: number };
    __GAME_READY__?: boolean;
  }
}

let session: { dispose: () => void } | null = null;
let controller: TrainingController | null = null;
let currentSnapshot: GameSnapshot | null = null;
const listeners = new Set<() => void>();
const notify = () => { for (const fn of listeners) fn(); };

export function startGame(canvas: HTMLCanvasElement): void {
  stopGame();
  const input = new Input(canvas);
  const audio = new AudioSystem();
  controller = new TrainingController(canvas, input, audio);
  controller.subscribe(() => { currentSnapshot = controller?.getSnapshot() ?? null; notify(); });
  currentSnapshot = controller.getSnapshot();
  controller.startLoop();
  const onResize = () => controller?.scene.resize();
  window.addEventListener("resize", onResize);
  window.__gameProbe = () => controller?.getPlayerPosition() ?? { x: 0, y: 0, z: 0 };
  window.__trainingProbe = () => currentSnapshot;
  window.__gameMetrics = () => controller?.getMetrics() ?? { calls: 0, triangles: 0, geometries: 0 };
  notify();
  session = {
    dispose: () => {
      window.removeEventListener("resize", onResize);
      controller?.dispose(); controller = null;
      input.dispose(); audio.dispose();
      delete window.__gameProbe; delete window.__trainingProbe; delete window.__gameMetrics;
      window.__GAME_READY__ = false;
      currentSnapshot = null;
    },
  };
}

export function stopGame(): void { session?.dispose(); session = null; }
export function getGameSnapshot(): GameSnapshot | null { return currentSnapshot; }
export function subscribeGame(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
export function dispatchGame(action: GameAction, payload?: unknown): void { controller?.dispatch(action, payload); }
