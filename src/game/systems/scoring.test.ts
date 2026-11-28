import { describe, expect, it } from "vitest";
import { GasModel } from "./gas";
import { HealthSystem } from "./health";
import { ScoringSystem } from "./scoring";

describe("气体分层模型", () => {
  it("初始下层比上层更危险，完整通风后三层合格", () => {
    const gas = new GasModel();
    expect(gas.read("lower").safe).toBe(false);
    expect(gas.read("upper").safe).toBe(false);
    gas.startVentilation();
    for (let i = 0; i < 360; i++) gas.update(1 / 60);
    expect(gas.fullyVentilated).toBe(true);
    for (const layer of ["upper", "middle", "lower"] as const) expect(gas.read(layer).safe).toBe(true);
  });

  it("下层初始暴露会伤害健康并出现症状", () => {
    const gas = new GasModel();
    const health = new HealthSystem();
    for (let i = 0; i < 90; i++) health.applyExposure(gas.expose("lower", 1 / 60));
    expect(health.value).toBeLessThan(100);
    expect(health.symptom).not.toBe("正常");
  });
});

describe("评分", () => {
  it("扣分和错误原因会进入成绩单", () => {
    const score = new ScoringSystem();
    score.penalize(5, "只测井口", 25, "上中下分层检测");
    expect(score.total).toBe(75);
    expect(score.snapshot().levelScores["5"]).toBe(75);
    expect(score.snapshot().errors[0].correction).toContain("分层");
  });
});
