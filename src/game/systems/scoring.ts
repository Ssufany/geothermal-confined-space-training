export interface ErrorRecord { level: number; action: string; deduction: number; correction: string }
export interface ScoreSnapshot { total: number; errors: ErrorRecord[]; levelScores: Record<string, number> }

export class ScoringSystem {
  readonly errors: ErrorRecord[] = [];
  total = 100;
  penalize(level: number, action: string, deduction: number, correction: string): void {
    this.total = Math.max(0, this.total - deduction);
    this.errors.push({ level, action, deduction, correction });
  }
  reset(): void { this.total = 100; this.errors.length = 0; }
  snapshot(): ScoreSnapshot {
    const levelScores: Record<string, number> = { "5": 100, "7": 100 };
    for (const e of this.errors) {
      const key = String(e.level);
      levelScores[key] = Math.max(0, (levelScores[key] ?? 100) - e.deduction);
    }
    return { total: this.total, errors: this.errors.map(e => ({ ...e })), levelScores };
  }
}
