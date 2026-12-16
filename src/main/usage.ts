import type { UsageSnapshot } from '../shared/types';
import type { TokenUsage } from './models/types';

export interface UsagePrices {
  budgetUsd: number;
  inputPricePerM: number;
  outputPricePerM: number;
}

export interface UsageUpdate {
  snapshot: UsageSnapshot;
  /** Milestone notices reached for the first time (10, 20, 30, 40). */
  notices: number[];
  /** Budget pause prompts reached for the first time (50, 100). */
  pauseAt: 50 | 100 | null;
}

/**
 * Session usage meter. It estimates cost from token counts and fixed prices,
 * emits notices at 10/20/30/40 percent, and asks for a pause at 50 and 100.
 */
export class UsageMeter {
  private tokensIn = 0;
  private tokensOut = 0;
  private notices = new Set<number>();
  private pauses = new Set<number>();

  reset(): void {
    this.tokensIn = 0;
    this.tokensOut = 0;
    this.notices.clear();
    this.pauses.clear();
  }

  snapshot(prices: UsagePrices): UsageSnapshot {
    const budget = Number(prices.budgetUsd) > 0 ? Number(prices.budgetUsd) : 0;
    const costUsd = (this.tokensIn / 1e6) * Number(prices.inputPricePerM || 0) + (this.tokensOut / 1e6) * Number(prices.outputPricePerM || 0);
    return {
      tokensIn: this.tokensIn,
      tokensOut: this.tokensOut,
      costUsd,
      percent: budget > 0 ? (costUsd / budget) * 100 : 0,
      budgetUsd: budget,
    };
  }

  record(usage: TokenUsage | null | undefined, prices: UsagePrices): UsageUpdate {
    this.tokensIn += Number(usage?.prompt_tokens) || 0;
    this.tokensOut += Number(usage?.completion_tokens) || 0;
    const snapshot = this.snapshot(prices);
    const notices: number[] = [];
    for (const pct of [10, 20, 30, 40]) {
      if (snapshot.percent >= pct && !this.notices.has(pct)) {
        this.notices.add(pct);
        notices.push(pct);
      }
    }
    let pauseAt: 50 | 100 | null = null;
    if (snapshot.percent >= 50 && !this.pauses.has(50)) {
      this.pauses.add(50);
      pauseAt = 50;
    } else if (snapshot.percent >= 100 && !this.pauses.has(100)) {
      this.pauses.add(100);
      pauseAt = 100;
    }
    return { snapshot, notices, pauseAt };
  }
}
