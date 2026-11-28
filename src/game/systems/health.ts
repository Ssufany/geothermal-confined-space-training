import thresholds from "@/data/thresholds.json";

export type Symptom = "正常" | "轻度" | "中度" | "重度" | "意识丧失";

export class HealthSystem {
  value = 100;
  exposure = 0;
  get symptom(): Symptom {
    if (this.value <= 0) return "意识丧失";
    if (this.value < thresholds.health.severeBelow) return "重度";
    if (this.value < thresholds.health.moderateBelow) return "中度";
    if (this.value < thresholds.health.mildBelow) return "轻度";
    return "正常";
  }
  get collapsed(): boolean { return this.value <= 0; }
  reset(): void { this.value = 100; this.exposure = 0; }
  applyExposure(amount: number): void {
    this.exposure += Math.max(0, amount);
    this.value = Math.max(0, this.value - Math.max(0, amount));
  }
}
