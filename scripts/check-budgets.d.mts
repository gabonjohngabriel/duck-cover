export const BUDGETS: {
  readonly coreJsCssGzipBytes: number;
  readonly zone1Bytes: number;
  readonly zone2Bytes: number;
  readonly zone3Bytes: number;
  readonly hdriBytes: number;
  readonly totalPayloadBytes: number;
};

export interface DistBudgetReport {
  ok: boolean;
  errors: string[];
  coreJsCssGzipBytes: number;
  zone1Bytes: number;
  zone2Bytes: number;
  zone3Bytes: number;
  totalPayloadBytes: number;
}

export function checkDistBudgets(distDir: string): DistBudgetReport;
