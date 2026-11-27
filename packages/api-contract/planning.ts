export type Budget = {
  month: string;
  limit_paise: number;
  spent_paise: number;
  remaining_paise: number;
  over_budget: boolean;
  category_limits: { category_id: string; limit_paise: number; spent_paise: number }[];
};
export type SavingsGoal = {
  id: string;
  name: string;
  target_paise: number;
  saved_paise: number;
  version: number;
};
export const rupees = (paise: number) => (paise / 100).toFixed(2);
