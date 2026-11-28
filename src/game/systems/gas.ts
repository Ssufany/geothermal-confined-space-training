import thresholdsData from "@/data/thresholds.json";

export type LayerId = "upper" | "middle" | "lower";
export type GasKey = "o2" | "h2s" | "co" | "co2" | "lel";
export type GasReading = Record<GasKey, number>;
export type LayerReading = GasReading & { safe: boolean; reasons: string[] };

export const LAYERS: LayerId[] = ["upper", "middle", "lower"];
export const GAS_SEQUENCE: { key: GasKey; label: string; unit: string }[] = [
  { key: "o2", label: "氧气 O₂", unit: "%" },
  { key: "lel", label: "可燃气", unit: "%LEL" },
  { key: "h2s", label: "硫化氢 H₂S", unit: "ppm" },
  { key: "co", label: "一氧化碳 CO", unit: "ppm" },
  { key: "co2", label: "二氧化碳 CO₂", unit: "%" },
];

const cfg = thresholdsData;
const clone = (r: GasReading): GasReading => ({ ...r });

export class GasModel {
  private seconds = 0;
  private ventilating = false;
  readonly layers: Record<LayerId, GasReading> = {
    upper: clone(cfg.layers.upper.initial),
    middle: clone(cfg.layers.middle.initial),
    lower: clone(cfg.layers.lower.initial),
  };

  reset(): void {
    this.seconds = 0;
    this.ventilating = false;
    for (const layer of LAYERS) Object.assign(this.layers[layer], cfg.layers[layer].initial);
  }

  startVentilation(): void { this.ventilating = true; }
  stopVentilation(): void { this.ventilating = false; }
  get isVentilating(): boolean { return this.ventilating; }
  get ventilationSeconds(): number { return this.seconds; }
  get ventilationProgress(): number { return Math.min(1, this.seconds / cfg.ventilationSeconds); }
  get fullyVentilated(): boolean { return this.seconds + 1e-9 >= cfg.ventilationSeconds; }

  update(dt: number): void {
    if (!this.ventilating) return;
    this.seconds += dt;
    for (const layer of LAYERS) {
      const source = cfg.layers[layer];
      const current = this.layers[layer];
      for (const key of Object.keys(current) as GasKey[]) {
        current[key] = source.fresh[key] + (source.initial[key] - source.fresh[key]) * Math.exp(-source.ventRate * this.seconds);
      }
    }
  }

  read(layer: LayerId): LayerReading {
    const value = clone(this.layers[layer]);
    const reasons: string[] = [];
    if (value.o2 < cfg.oxygen.min || value.o2 > cfg.oxygen.max) reasons.push("氧含量不合格");
    if (value.h2s >= cfg.h2sLowPpm) reasons.push("H₂S 达到或超过低报值");
    if (value.co >= cfg.coLowPpm) reasons.push("CO 达到或超过低报值");
    if (value.lel > cfg.lelMaxPercent) reasons.push("可燃气超过 10% LEL");
    return { ...value, safe: reasons.length === 0, reasons };
  }

  expose(layer: LayerId, dt: number): number {
    const r = this.layers[layer];
    const toxic = Math.max(0, r.h2s - cfg.h2sLowPpm) * cfg.health.h2sDamagePerPpmSecond;
    const oxygen = Math.max(0, cfg.oxygen.min - r.o2) * cfg.health.oxygenDamagePerPercentSecond;
    return (toxic + oxygen) * dt;
  }
}

export const thresholds = cfg;
